"""Pay for a visit's extra work the way the app does: through the provider's own message."""

from dataclasses import dataclass

from apps.commerce.models import PaymentAttempt
from apps.commerce.providers import ProviderPayment
from apps.commerce.services import apply_provider_payment
from apps.fulfilment.models import PriceRevision, ScopeAmendment, WorkTask


@dataclass
class PaidWork:
    amendment: ScopeAmendment
    price_revision: PriceRevision
    work_tasks: list[WorkTask]


def capture_extra_work(attempt: PaymentAttempt, payment: ProviderPayment) -> PaidWork:
    apply_provider_payment(payment=payment)
    revision = PriceRevision.objects.select_related("amendment").get(payment_attempt=attempt)
    return PaidWork(
        amendment=revision.amendment,
        price_revision=revision,
        work_tasks=list(
            WorkTask.objects.filter(
                scope_amendment_line__amendment=revision.amendment, kind=WorkTask.Kind.AMENDMENT
            )
        ),
    )
