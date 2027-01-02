from __future__ import annotations

from io import BytesIO
from pathlib import Path
import re
import zipfile
import zlib

from django.core.files.base import ContentFile


PDF_STREAM_RE = re.compile(rb"(<<(?:(?!>>).)*?>>\s*stream\r?\n)(.*?)(\r?\nendstream)", re.DOTALL)


def optimize_uploaded_document(uploaded_file) -> tuple[object, dict]:
    """
    Attempt safe, lossless server-side compression for PDF and DOCX files.
    Returns (file_or_content_file, compression_metadata).
    Always keeps the original file if compression fails or doesn't save bytes.
    """
    original_name = getattr(uploaded_file, "name", "document")
    original_size = int(getattr(uploaded_file, "size", 0) or 0)
    extension = Path(original_name).suffix.lower()

    default_meta = {
        "original_bytes": original_size,
        "stored_bytes": original_size,
        "saved_bytes": 0,
        "saved_percent": 0,
        "method": "original",
    }

    if original_size <= 0:
        return uploaded_file, default_meta

    try:
        raw = uploaded_file.read()
        if hasattr(uploaded_file, "seek"):
            uploaded_file.seek(0)
    except Exception:
        return uploaded_file, default_meta

    actual_size = len(raw)
    default_meta["original_bytes"] = actual_size
    default_meta["stored_bytes"] = actual_size

    if extension == ".docx":
        compressed = _recompress_docx(raw)
        if compressed and len(compressed) < actual_size:
            saved = actual_size - len(compressed)
            cf = ContentFile(compressed, name=original_name)
            cf.content_type = getattr(
                uploaded_file,
                "content_type",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
            return cf, {
                "original_bytes": actual_size,
                "stored_bytes": len(compressed),
                "saved_bytes": saved,
                "saved_percent": round((saved / actual_size) * 100),
                "method": "docx_deflate_max",
            }

    if extension == ".pdf":
        compressed = _lossless_compress_pdf_streams(raw)
        if compressed and len(compressed) < actual_size:
            saved = actual_size - len(compressed)
            cf = ContentFile(compressed, name=original_name)
            cf.content_type = getattr(uploaded_file, "content_type", "application/pdf")
            return cf, {
                "original_bytes": actual_size,
                "stored_bytes": len(compressed),
                "saved_bytes": saved,
                "saved_percent": round((saved / actual_size) * 100),
                "method": "pdf_flate_lossless",
            }

    return uploaded_file, default_meta


def _recompress_docx(raw: bytes) -> bytes | None:
    try:
        in_buf = BytesIO(raw)
        out_buf = BytesIO()
        with zipfile.ZipFile(in_buf, "r") as zin, zipfile.ZipFile(
            out_buf,
            "w",
            compression=zipfile.ZIP_DEFLATED,
            compresslevel=9,
        ) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                if item.is_dir():
                    zout.writestr(item, data)
                else:
                    info = zipfile.ZipInfo(item.filename, date_time=item.date_time)
                    info.external_attr = item.external_attr
                    zout.writestr(
                        info,
                        data,
                        compress_type=zipfile.ZIP_DEFLATED,
                        compresslevel=9,
                    )
        return out_buf.getvalue()
    except Exception:
        return None


def _lossless_compress_pdf_streams(raw: bytes) -> bytes | None:
    """
    Re-compress uncompressed PDF stream objects using FlateDecode (zlib level 9),
    rebuilding the cross-reference table only if the PDF uses a classic xref table
    and contains no already-compressed/encrypted streams. Safe fallback returns None.
    """
    if not raw.startswith(b"%PDF-") or b"/Encrypt" in raw or b"/ObjStm" in raw:
        return None
    if b"xref\n" not in raw and b"xref\r\n" not in raw:
        return None

    # Only compress simple single-xref PDFs to guarantee 100% viewer compatibility.
    if raw.count(b"startxref") != 1:
        return None

    obj_pattern = re.compile(rb"(\d+)\s+(\d+)\s+obj\b(.*?)\bendobj", re.DOTALL)
    matches = list(obj_pattern.finditer(raw))
    if not matches:
        return None

    changed = False
    header = raw[: matches[0].start()]
    rebuilt = bytearray(header)
    offsets: dict[int, int] = {}

    for match in matches:
        obj_num = int(match.group(1))
        gen_num = match.group(2)
        body = match.group(3)

        new_body = body
        if b"stream" in body and b"/Filter" not in body and b"/Length" in body:
            s_match = PDF_STREAM_RE.search(body)
            if s_match:
                prefix, stream_data, suffix = s_match.group(1), s_match.group(2), s_match.group(3)
                compressed = zlib.compress(stream_data, level=9)
                if len(compressed) + 24 < len(stream_data):
                    dict_part = prefix.split(b"stream", 1)[0]
                    # Inject /Filter /FlateDecode and update /Length safely.
                    dict_part = re.sub(
                        rb"/Length\s+\d+",
                        f"/Length {len(compressed)} /Filter /FlateDecode".encode("ascii"),
                        dict_part,
                        count=1,
                    )
                    if b"/Filter /FlateDecode" in dict_part:
                        newline = b"\r\n" if prefix.endswith(b"\r\n") else b"\n"
                        new_body = (
                            body[: s_match.start()]
                            + dict_part
                            + b"stream"
                            + newline
                            + compressed
                            + suffix
                            + body[s_match.end() :]
                        )
                        changed = True

        if obj_num in offsets:
            return None
        offsets[obj_num] = len(rebuilt)
        rebuilt.extend(match.group(1) + b" " + gen_num + b" obj" + new_body + b"endobj\n")

    if not changed:
        return None

    # Rebuild classic xref table cleanly
    max_obj = max(offsets.keys())
    size_match = re.search(rb"/Size\s+(\d+)", raw[raw.rfind(b"trailer") :]) if b"trailer" in raw else None
    if size_match and max_obj + 1 != int(size_match.group(1)):
        return None
    xref_pos = len(rebuilt)
    rebuilt.extend(f"xref\n0 {max_obj + 1}\n".encode("ascii"))
    rebuilt.extend(b"0000000000 65535 f \n")
    for idx in range(1, max_obj + 1):
        off = offsets.get(idx)
        if off is not None:
            rebuilt.extend(f"{off:010d} 00000 n \n".encode("ascii"))
        else:
            rebuilt.extend(b"0000000000 65535 f \n")

    trailer_slice = raw[raw.rfind(b"trailer") :] if b"trailer" in raw else raw
    root_match = re.search(rb"/Root\s+(\d+\s+\d+\s+R)", trailer_slice)
    if not root_match:
        return None
    info_match = re.search(rb"/Info\s+(\d+\s+\d+\s+R)", trailer_slice)
    info_part = f" /Info {info_match.group(1).decode('ascii')}".encode("ascii") if info_match else b""
    rebuilt.extend(
        f"trailer\n<< /Size {max_obj + 1} /Root ".encode("ascii")
        + root_match.group(1)
        + info_part
        + f" >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(rebuilt)
