"""Who answers the chat, as the API reports it. Chosen by one switch, `AI_ASSISTANT_ENABLED`."""

from django.db import models


class AssistantMode(models.TextChoices):
    #: The AI agent (Gemini), paid per token.
    AI = "ai", "AI agent"
    #: Fixed steps and buttons over the same booking tools. No model, no per-message cost.
    GUIDED = "guided", "Guided chat"
