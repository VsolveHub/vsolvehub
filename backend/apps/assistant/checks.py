"""Deploy-time warnings for the booking chat's settings (`manage.py check`, `migrate`)."""

import os
from typing import Any

from django.core import checks

#: Renamed to `AI_ASSISTANT_ENABLED` in contract 1.118.0. A server still setting only the old
#: name would quietly get the guided chat, so it is called out wherever checks run.
RENAMED_SWITCH = "ASSISTANT_ENABLED"


@checks.register()
def renamed_assistant_switch(**_kwargs: Any) -> list[checks.CheckMessage]:
    if RENAMED_SWITCH not in os.environ:
        return []
    return [
        checks.Warning(
            f"{RENAMED_SWITCH} is no longer read.",
            hint=(
                "Set AI_ASSISTANT_ENABLED=true for the AI chat, or false (the default) for the "
                f"guided chat, and delete {RENAMED_SWITCH} from the environment."
            ),
            id="assistant.W001",
        )
    ]
