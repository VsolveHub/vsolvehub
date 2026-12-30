"""Root API routes."""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from django.urls.resolvers import URLPattern, URLResolver
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

urlpatterns: list[URLPattern | URLResolver] = [
    path("admin/", admin.site.urls),
    path("api/v1/auth/", include("apps.identity.urls")),
    path("api/v1/", include("apps.identity.operations_urls")),
    path("api/v1/", include("apps.carts.urls")),
    path("api/v1/", include("apps.assignments.urls")),
    path("api/v1/", include("apps.commerce.urls")),
    path("api/v1/", include("apps.legal.urls")),
    path("api/v1/", include("apps.fulfilment.urls")),
    path("api/v1/", include("apps.cases.urls")),
    path("api/v1/", include("apps.payouts.urls")),
    path("api/v1/", include("apps.notifications.urls")),
    path("api/v1/", include("apps.assistant.urls")),
    path("api/v1/", include("apps.catalog.urls")),
    path("api/v1/", include("apps.locations.urls")),
    path("api/v1/", include("apps.partners.urls")),
    path("api/v1/", include("apps.requirements.urls")),
    path("api/v1/", include("apps.ratings.urls")),
    path("api/v1/", include("apps.listings.urls")),
    path("api/v1/", include("apps.rental.urls")),
    path("api/v1/", include("apps.stay.urls")),
    path("api/v1/", include("apps.wallet.urls")),
    path("api/v1/", include("apps.loyalty.urls")),
    path("api/v1/", include("apps.ops_reports.urls")),
    path("api/v1/", include("apps.stories.urls")),
    path("api/v1/health/", include("apps.health.urls")),
    path("api/v1/", include("apps.mobile.urls")),
    path("api/v1/", include("apps.rides.urls")),
    path("api/v1/", include("apps.shared_trips.urls")),
]

if settings.API_DOCS_ENABLED:
    urlpatterns += [
        path("api/v1/schema/", SpectacularAPIView.as_view(), name="api-schema"),
        path(
            "api/v1/docs/",
            SpectacularSwaggerView.as_view(url_name="api-schema"),
            name="api-docs",
        ),
    ]

if settings.DEBUG or getattr(settings, "DOCUMENT_STORAGE_PROVIDER", "") in ("development", "local"):
    from apps.foundation.views import DevStorageView

    urlpatterns += [
        path(
            "api/v1/dev-storage/<str:bucket>/<path:object_key>",
            DevStorageView.as_view(),
            name="dev-storage",
        ),
    ]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static("/catalog/", document_root=settings.MEDIA_ROOT)
