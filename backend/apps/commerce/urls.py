from django.urls import path

from apps.commerce import home_money
from apps.commerce.financial_alerts import FinancialAlertListView, FinancialAlertResolveView
from apps.commerce.views import (
    BookingGroupRefundSummaryView,
    CheckoutPaymentView,
    FinanceRefundCollectionView,
    FinanceRefundReconcileView,
    FinanceRefundRetryView,
    OperationsRefundListView,
    OrderDetailView,
    PaymentAttemptCollectionView,
    PaymentAttemptDetailView,
    PaymentAttemptReconcileView,
    PaymentPreviewView,
    PublishedCancellationPolicyView,
    RazorpayWebhookView,
    RefundDetailView,
    SampleReceiptView,
    TaxDocumentDetailView,
    TaxDocumentDownloadView,
)

urlpatterns = [
    path("operations/financial-exceptions/", FinancialAlertListView.as_view()),
    path(
        "operations/financial-exceptions/<uuid:alert_id>/resolve",
        FinancialAlertResolveView.as_view(),
    ),
    # Operations: the Home services Money tab.
    path("ops/home-services/money", home_money.MoneySummaryView.as_view(), name="ops-home-money"),
    path(
        "ops/home-services/money/payments",
        home_money.MoneyPaymentsView.as_view(),
        name="ops-home-money-payments",
    ),
    # Public: what the Refund & Cancellation page states, and the receipt reviewers ask to see.
    path("legal/cancellation-policy/", PublishedCancellationPolicyView.as_view()),
    path("legal/sample-receipt/", SampleReceiptView.as_view()),
    path("customer/payment-preview/", PaymentPreviewView.as_view()),
    path("payment-attempts/", PaymentAttemptCollectionView.as_view()),
    path("payment-attempts/<uuid:attempt_id>/", PaymentAttemptDetailView.as_view()),
    path(
        "payment-attempts/<uuid:attempt_id>/reconcile/",
        PaymentAttemptReconcileView.as_view(),
    ),
    path("checkouts/<uuid:checkout_id>/payment/", CheckoutPaymentView.as_view()),
    path("payment-webhooks/razorpay/", RazorpayWebhookView.as_view()),
    path("operations/refunds/", OperationsRefundListView.as_view()),
    path("finance/refunds/", FinanceRefundCollectionView.as_view()),
    path("finance/refunds/<uuid:refund_id>/reconcile/", FinanceRefundReconcileView.as_view()),
    path("finance/refunds/<uuid:refund_id>/retry/", FinanceRefundRetryView.as_view()),
    path("refunds/<uuid:refund_id>/", RefundDetailView.as_view()),
    path("booking-groups/<uuid:group_id>/refund-summary/", BookingGroupRefundSummaryView.as_view()),
    path("orders/<uuid:order_id>/", OrderDetailView.as_view()),
    path("tax-documents/<uuid:document_id>/", TaxDocumentDetailView.as_view()),
    path(
        "tax-documents/<uuid:document_id>/download/",
        TaxDocumentDownloadView.as_view(),
    ),
]
