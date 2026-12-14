from django.urls import path

from apps.legal.views import (
    BookingTermsView,
    LegalAcceptanceView,
    LegalDocumentDetailView,
    LegalDocumentListView,
)

urlpatterns = [
    path("legal/documents/", LegalDocumentListView.as_view()),
    path("legal/documents/<slug:slug>/", LegalDocumentDetailView.as_view()),
    path("legal/booking-terms/", BookingTermsView.as_view()),
    path("legal/acceptances/", LegalAcceptanceView.as_view()),
]
