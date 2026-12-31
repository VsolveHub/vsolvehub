from django.apps import AppConfig


class RentalConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.rental"
    label = "rental"
    verbose_name = "A7 Rental"

    def ready(self) -> None:
        # Registers the SELF_DRIVE_ACCESS system check. Imported here: it reads settings and the
        # app registry must be ready first.
        from apps.rental.vehicles import access  # noqa: F401, PLC0415
