"""Only a Partner deletion removes Partner supply when both accounts exist."""

import pytest
from django.utils import timezone

from apps.identity.account_deletion import cancel_deletion_on_sign_in, request_account_deletion
from apps.identity.models import AccountScope, CustomerProfile, User
from apps.partners.capabilities import has_approved_application
from apps.partners.models import PartnerApplication, PartnerProfile

pytestmark = pytest.mark.django_db


def test_customer_closure_does_not_remove_partner_eligibility() -> None:
    user = User.objects.create_user(phone_number="+919888888888")
    CustomerProfile.objects.create(user=user, display_name="Customer", opened_at=timezone.now())
    partner = PartnerProfile.objects.create(user=user, display_name="Partner")
    PartnerApplication.objects.create(partner=partner, status=PartnerApplication.Status.APPROVED)
    request_account_deletion(user=user, scope=AccountScope.CUSTOMER, current_session_key=None)
    assert has_approved_application(partner)
    request_account_deletion(user=user, scope=AccountScope.PARTNER, current_session_key=None)
    assert not has_approved_application(partner)
    cancel_deletion_on_sign_in(user, app=AccountScope.CUSTOMER)
    assert not has_approved_application(partner)
    cancel_deletion_on_sign_in(user, app=AccountScope.PARTNER)
    assert has_approved_application(partner)
