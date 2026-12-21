"""Read-only public catalog API."""

from django.utils.cache import patch_cache_control
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.catalog.search import log_search, search_catalogue
from apps.catalog.selectors import (
    active_promo_banners,
    public_categories,
    public_service_by_slug,
    public_service_cards,
    public_service_index,
    public_services_for_category,
)
from apps.catalog.serializers import (
    CategorySerializer,
    PromoBannerSerializer,
    SearchQuerySerializer,
    SearchResponseSerializer,
    ServiceCardSerializer,
    ServiceDetailSerializer,
    ServiceIndexItemSerializer,
)
from common.errors.serializers import ApiErrorSerializer


class CategoryListView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(tags=["Catalog"], responses={200: CategorySerializer(many=True)})
    def get(self, _request: Request) -> Response:
        return Response(CategorySerializer(public_categories(), many=True).data)


class CategoryServiceListView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(tags=["Catalog"], responses={200: ServiceCardSerializer(many=True)})
    def get(self, _request: Request, category_slug: str) -> Response:
        services = public_services_for_category(category_slug)
        return Response(ServiceCardSerializer(services, many=True).data)


class ServiceIndexView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        operation_id="catalog_service_index",
        tags=["Catalog"],
        responses={200: ServiceIndexItemSerializer(many=True)},
    )
    def get(self, _request: Request) -> Response:
        response = Response(ServiceIndexItemSerializer(public_service_index(), many=True).data)
        patch_cache_control(response, public=True, max_age=300, stale_while_revalidate=600)
        return response


class ServiceDetailView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Catalog"],
        responses={
            200: ServiceDetailSerializer,
            404: ApiErrorSerializer,
        },
    )
    def get(self, _request: Request, service_slug: str) -> Response:
        return Response(ServiceDetailSerializer(public_service_by_slug(service_slug)).data)


class ServiceConfigurationView(ServiceDetailView):
    """Stable configuration endpoint retained separately for booking-workspace caching."""


class PromoBannerListView(APIView):
    """Display-only promotional banners for service pages. Never read by pricing."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    @extend_schema(
        tags=["Catalog"],
        parameters=[
            OpenApiParameter(
                "category",
                str,
                required=False,
                description="Category slug; adds that category's banners to the site-wide ones.",
            )
        ],
        responses={200: PromoBannerSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        category_slug = request.query_params.get("category") or None
        response = Response(
            PromoBannerSerializer(active_promo_banners(category_slug), many=True).data
        )
        patch_cache_control(response, public=True, max_age=60)
        return response


class CatalogSearchView(APIView):
    """One catalogue search for the website, the app and the assistant (`apps/catalog/search.py`).

    Signed-out customers use it, so it is throttled per IP (`search` rate). What was searched is
    logged without any user, phone number or IP, so Operations can see what customers ask for that
    the catalogue does not answer.
    """

    authentication_classes = ()
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "search"

    @extend_schema(
        operation_id="catalog_search",
        tags=["Catalog"],
        parameters=[SearchQuerySerializer],
        responses={
            200: SearchResponseSerializer,
            400: ApiErrorSerializer,
            429: ApiErrorSerializer,
        },
    )
    def get(self, request: Request) -> Response:
        params = SearchQuerySerializer(data=request.query_params)
        params.is_valid(raise_exception=True)
        text: str = params.validated_data["q"]
        result = search_catalogue(text)
        log_search(result, input_kind=params.validated_data["input"])
        data: dict[str, object] = {
            "query": result.query,
            "searched_for": result.searched_for,
            "match": result.match,
            "services": public_service_cards(service.id for service in result.services),
            "categories": [{"slug": ref.slug, "name": ref.name} for ref in result.categories],
        }
        response = Response(SearchResponseSerializer(data).data)
        patch_cache_control(response, no_store=True)
        return response
