from io import BytesIO
import re
import zipfile
import zlib

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .compression import optimize_uploaded_document
from .models import MedicalDocument


User = get_user_model()


def _build_simple_uncompressed_pdf(stream_text: bytes) -> bytes:
    header = b"%PDF-1.4\n"
    obj1 = b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    obj2 = b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
    obj3 = (
        b"3 0 obj\n"
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\n"
        b"endobj\n"
    )
    obj4 = (
        f"4 0 obj\n<< /Length {len(stream_text)} >>\nstream\n".encode("ascii")
        + stream_text
        + b"\nendstream\nendobj\n"
    )
    body = bytearray(header)
    offsets = []
    for obj in (obj1, obj2, obj3, obj4):
        offsets.append(len(body))
        body.extend(obj)
    xref_pos = len(body)
    body.extend(b"xref\n0 5\n0000000000 65535 f \n")
    for off in offsets:
        body.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    body.extend(f"trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(body)


@override_settings(MEDIA_ROOT="test_media")
class MedicalDocumentApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="doc-user",
            email="doc@example.com",
            password="test-password-123",
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_upload_document_creates_owner_scoped_record(self):
        upload = SimpleUploadedFile(
            "blood-report.pdf",
            b"%PDF-1.4 test",
            content_type="application/pdf",
        )

        response = self.client.post(
            "/api/v1/documents/",
            {
                "title": "Blood report",
                "document_type": "lab_report",
                "file": upload,
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], "uploaded")
        self.assertIn("size_bytes", response.data)
        self.assertIn("preview_url", response.data)
        self.assertIn("compression", response.data["analysis_handoff"])
        document = MedicalDocument.objects.get(owner=self.user)
        self.assertEqual(document.status, "uploaded")
        self.assertEqual(document.analysis_handoff["ready_for"], "report_analysis")

    def test_patch_document_updates_metadata(self):
        document = MedicalDocument.objects.create(
            owner=self.user,
            title="Old Title",
            document_type="other",
            file="medical_documents/user_1/cert.pdf",
            original_filename="cert.pdf",
            content_type="application/pdf",
            size_bytes=128,
        )

        response = self.client.patch(
            f"/api/v1/documents/{document.id}/",
            {
                "title": "Influenza Vaccine Certificate",
                "document_type": "vaccination_certificate",
                "source_date": "2026-12-20",
                "description": "City Clinic booster",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["title"], "Influenza Vaccine Certificate")
        self.assertEqual(response.data["document_type"], "vaccination_certificate")
        self.assertEqual(response.data["source_date"], "2026-12-20")
        self.assertEqual(response.data["description"], "City Clinic booster")
        document.refresh_from_db()
        self.assertEqual(document.title, "Influenza Vaccine Certificate")

    def test_optimize_uploaded_document_compresses_pdf_losslessly(self):
        original_stream = (b"BT /F1 12 Tf 72 720 Td (MedClaro Vaccination Record) Tj ET\n") * 40
        pdf_bytes = _build_simple_uncompressed_pdf(original_stream)
        upload = SimpleUploadedFile("vaccine.pdf", pdf_bytes, content_type="application/pdf")

        optimized, meta = optimize_uploaded_document(upload)
        compressed_bytes = optimized.read()

        self.assertTrue(compressed_bytes.startswith(b"%PDF-"))
        self.assertTrue(compressed_bytes.rstrip().endswith(b"%%EOF"))
        self.assertIn(b"/FlateDecode", compressed_bytes)
        self.assertLess(len(compressed_bytes), len(pdf_bytes))
        self.assertEqual(meta["method"], "pdf_flate_lossless")
        self.assertGreater(meta["saved_bytes"], 0)
        self.assertEqual(meta["stored_bytes"], len(compressed_bytes))

        match = re.search(rb"/Filter /FlateDecode\s*>>\s*stream\n(.*?)\nendstream", compressed_bytes, re.DOTALL)
        self.assertIsNotNone(match)
        self.assertEqual(zlib.decompress(match.group(1)), original_stream)

    def test_optimize_uploaded_document_recompresses_docx(self):
        buf = BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
            zf.writestr("word/document.xml", "<w:p>MedClaro Summary</w:p>" * 120)
        docx_bytes = buf.getvalue()
        upload = SimpleUploadedFile(
            "summary.docx",
            docx_bytes,
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )

        optimized, meta = optimize_uploaded_document(upload)
        compressed_bytes = optimized.read()

        self.assertLess(len(compressed_bytes), len(docx_bytes))
        self.assertEqual(meta["method"], "docx_deflate_max")
        with zipfile.ZipFile(BytesIO(compressed_bytes), "r") as zf:
            self.assertEqual(zf.read("word/document.xml").decode("utf-8"), "<w:p>MedClaro Summary</w:p>" * 120)

    def test_rejects_unsupported_file_extension(self):
        upload = SimpleUploadedFile(
            "notes.exe",
            b"bad",
            content_type="application/octet-stream",
        )

        response = self.client.post(
            "/api/v1/documents/",
            {
                "title": "Bad file",
                "document_type": "other",
                "file": upload,
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)

    def test_document_list_is_owner_scoped(self):
        other = User.objects.create_user(username="other-doc", password="test-password-123")
        MedicalDocument.objects.create(
            owner=other,
            title="Other report",
            document_type="lab_report",
            file="medical_documents/user_2/other.pdf",
            original_filename="other.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )

        response = self.client.get("/api/v1/documents/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_delete_soft_deletes_document(self):
        document = MedicalDocument.objects.create(
            owner=self.user,
            title="Prescription",
            document_type="prescription",
            file="medical_documents/user_1/prescription.pdf",
            original_filename="prescription.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )

        response = self.client.delete(f"/api/v1/documents/{document.id}/")

        self.assertEqual(response.status_code, 204)
        document.refresh_from_db()
        self.assertTrue(document.is_deleted)
