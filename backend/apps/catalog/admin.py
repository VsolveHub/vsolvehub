from django.contrib import admin

from apps.catalog.models import (
    A1VariantConfiguration,
    Category,
    PromoBanner,
    SearchQueryLog,
    SearchSynonym,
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


@admin.register(SearchSynonym)
class SearchSynonymAdmin(admin.ModelAdmin):
    """Words customers say for what the catalogue names differently ("air conditioner" → "ac").

    Add a row when the search log shows people searching for something we do sell under another
    name. `phrase` is one to three words and is saved cleaned (lowercase, no punctuation).
    `means` is the catalogue words it stands for, separated by spaces; a short stem such as
    "plumb" finds both "plumber" and "plumbing". Untick `is_active` to switch a row off.
    """

    list_display = ("phrase", "means", "is_active")
    list_filter = ("is_active",)
    search_fields = ("phrase", "means")


@admin.register(SearchQueryLog)
class SearchQueryLogAdmin(admin.ModelAdmin):
    """What customers searched. Read-only; there is no user, phone number or IP in it.

    Filter `match` to "Nothing" or "Some words" each week: those are the searches the catalogue
    did not answer, so either a synonym is missing or customers want a service we do not sell.
    Rows older than 90 days are deleted automatically.
    """

    list_display = ("searched_for", "match", "result_count", "input", "created_at")
    list_filter = ("match", "input", "created_at")
    search_fields = ("searched_for",)
    date_hierarchy = "created_at"

    def has_add_permission(self, _request: object) -> bool:
        return False

    def has_change_permission(self, _request: object, _obj: object = None) -> bool:
        return False

    def has_delete_permission(self, _request: object, _obj: object = None) -> bool:
        return False
