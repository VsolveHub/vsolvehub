"""The site's URLs plus the requirement attachment routes, for `test_m2_attachments` only.

Contract 1.44.0 removed these operations from the published flow and kept the views.
"""

from django.urls import path

from apps.requirements.views.clarifications import (
    RequirementAttachmentCollectionView,
    RequirementAttachmentDetailView,
    RequirementAttachmentFinalizeView,
)
from config.urls import urlpatterns as site_urls

_BASE = "api/v1/requirements/<uuid:requirement_id>/attachments/"

urlpatterns = [
    path(f"{_BASE}uploads/", RequirementAttachmentCollectionView.as_view()),
    path(_BASE, RequirementAttachmentFinalizeView.as_view()),
    path(f"{_BASE}<uuid:attachment_id>/", RequirementAttachmentDetailView.as_view()),
    *site_urls,
]
