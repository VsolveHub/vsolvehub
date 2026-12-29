"""List the products to create in App Store Connect, with the price each one should have."""

from typing import Any

from django.core.management.base import BaseCommand

from apps.commerce.app_store import APPS, purchases_enabled, store_products
from apps.commerce.documents.money import format_money


class Command(BaseCommand):
    help = "List the in-app purchases to create in App Store Connect for each iPhone app."

    def handle(self, *_args: Any, **_options: Any) -> None:
        for app in APPS:
            state = "on" if purchases_enabled(app) else "off"
            self.stdout.write(f"\n{app.title()} app (Apple purchases are {state})")
            for product in store_products(app):
                self.stdout.write(
                    f"  {product.product_id}\n"
                    f"      {product.name} | {product.store_type} | "
                    f"about {format_money(product.price_paise)} including tax"
                )
