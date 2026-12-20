from django.contrib import admin

from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    PromoBanner,
    Service,
    ServiceMedia,
    ServicePolicy,
    ServiceQuestion,
    ServiceQuestionOption,
    ServiceVariant,
    Subcategory,
)

admin.site.register(Category)
admin.site.register(Subcategory)
admin.site.register(ServiceVariant)
admin.site.register(ServiceQuestion)
admin.site.register(ServiceQuestionOption)
admin.site.register(ServiceMedia)
admin.site.register(A1VariantConfiguration)


@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    """Searchable so a policy row can pick its service by name instead of a long dropdown."""

    search_fields = ("name", "slug")


@admin.register(ServicePolicy)
class ServicePolicyAdmin(admin.ModelAdmin):
    """Where Operations write a service's lines, including "Please keep ready" and its questions.

    Kinds: `CUSTOMER_PROVIDES` takes a short label (one to three words) in `text` and no title.
    `FAQ` takes the question in `title` and the answer in `text`. An item goes in one list only:
    either the professional brings it (the option's equipment) or the Customer keeps it ready.
    """

    list_display = ("service", "kind", "title", "text", "display_order", "is_active")
    list_filter = ("kind", "is_active")
    search_fields = ("service__name", "title", "text")
    autocomplete_fields = ("service",)
    list_select_related = ("service",)
    ordering = ("service__name", "kind", "display_order")


@admin.register(PromoBanner)
class PromoBannerAdmin(admin.ModelAdmin):
    list_display = ("title", "category", "is_active", "starts_at", "ends_at", "display_order")
    list_filter = ("is_active", "category")
    search_fields = ("title", "subtitle")
