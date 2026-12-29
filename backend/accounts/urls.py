from django.urls import path

from . import views


urlpatterns = [
    path("register/", views.register, name="accounts-register"),
    path("login/", views.login, name="accounts-login"),
    path("logout/", views.logout, name="accounts-logout"),
    path("me/", views.me, name="accounts-me"),
    path("me/avatar/", views.avatar, name="accounts-avatar"),
    path("avatars/<uuid:avatar_id>/", views.serve_avatar, name="accounts-serve-avatar"),
    path("change-password/", views.change_password, name="accounts-change-password"),
    path("delete/", views.delete_account, name="accounts-delete"),
]
