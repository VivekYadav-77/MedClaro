from django.contrib import admin

from .models import UserAccount


@admin.register(UserAccount)
class UserAccountAdmin(admin.ModelAdmin):
    list_display = ["user", "phone_number", "timezone", "has_avatar", "updated_at"]
    search_fields = ["user__username", "user__email", "user__first_name", "user__last_name", "phone_number"]
    readonly_fields = ["avatar_id", "avatar_content_type", "created_at", "updated_at"]
