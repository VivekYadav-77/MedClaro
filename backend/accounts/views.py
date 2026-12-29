import uuid

from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import UserAccount, get_or_create_account
from .serializers import (
    AccountUpdateSerializer,
    AvatarUploadSerializer,
    ChangePasswordSerializer,
    DeleteAccountSerializer,
    LoginSerializer,
    RegisterSerializer,
    UserSerializer,
)


@api_view(["POST"])
@permission_classes([AllowAny])
def register(request):
    serializer = RegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = serializer.save()
    token, _created = Token.objects.get_or_create(user=user)
    return Response(
        {
            "user": UserSerializer(user, context={"request": request}).data,
            "token": token.key,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([AllowAny])
def login(request):
    serializer = LoginSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = serializer.validated_data["user"]
    get_or_create_account(user)
    token, _created = Token.objects.get_or_create(user=user)
    return Response(
        {
            "user": UserSerializer(user, context={"request": request}).data,
            "token": token.key,
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    Token.objects.filter(user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me(request):
    if request.method == "GET":
        get_or_create_account(request.user)
        return Response(UserSerializer(request.user, context={"request": request}).data)

    serializer = AccountUpdateSerializer(
        data=request.data,
        context={"request": request},
    )
    serializer.is_valid(raise_exception=True)
    user = serializer.save()
    return Response(UserSerializer(user, context={"request": request}).data)


@api_view(["POST", "DELETE"])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def avatar(request):
    account = get_or_create_account(request.user)

    if request.method == "DELETE":
        account.delete_avatar_file()
        account.avatar = None
        account.avatar_id = None
        account.avatar_content_type = ""
        account.save(update_fields=["avatar", "avatar_id", "avatar_content_type", "updated_at"])
        request.user.account = account
        return Response(UserSerializer(request.user, context={"request": request}).data)

    serializer = AvatarUploadSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    uploaded_file = serializer.validated_data["avatar"]
    detected_type = serializer._detected_content_type

    account.delete_avatar_file()
    account.avatar = uploaded_file
    account.avatar_id = uuid.uuid4()
    account.avatar_content_type = detected_type
    account.save(update_fields=["avatar", "avatar_id", "avatar_content_type", "updated_at"])
    request.user.account = account
    return Response(UserSerializer(request.user, context={"request": request}).data)


@api_view(["GET"])
@permission_classes([AllowAny])
def serve_avatar(request, avatar_id):
    account = get_object_or_404(UserAccount, avatar_id=avatar_id)
    if not account.avatar:
        raise Http404("Avatar not found.")
    try:
        file_handle = account.avatar.open("rb")
    except FileNotFoundError as exc:
        raise Http404("Avatar file not found.") from exc

    response = FileResponse(
        file_handle,
        content_type=account.avatar_content_type or "application/octet-stream",
    )
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    serializer = ChangePasswordSerializer(
        data=request.data,
        context={"request": request},
    )
    serializer.is_valid(raise_exception=True)
    user = request.user
    user.set_password(serializer.validated_data["new_password"])
    user.save(update_fields=["password"])

    # Rotate auth token so other active sessions are invalidated cleanly.
    Token.objects.filter(user=user).delete()
    token = Token.objects.create(user=user)
    return Response(
        {
            "detail": "Password updated successfully.",
            "token": token.key,
            "user": UserSerializer(user, context={"request": request}).data,
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def delete_account(request):
    serializer = DeleteAccountSerializer(
        data=request.data,
        context={"request": request},
    )
    serializer.is_valid(raise_exception=True)
    user = request.user
    account = getattr(user, "account", None)
    if account:
        account.delete_avatar_file()
    Token.objects.filter(user=user).delete()
    user.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)
