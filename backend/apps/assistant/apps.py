from django.apps import AppConfig


class AssistantConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.assistant"

    def ready(self) -> None:
        from apps.assistant import checks  # noqa: F401, PLC0415
