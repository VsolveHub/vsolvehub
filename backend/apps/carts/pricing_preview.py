"""What a cart currently costs, before anything is quoted — visit by visit.

The cart carried no money at all: `CartItemDetailSerializer` published a name, a quantity and a
scope, and `CartSerializer` published no total. So the cart page had nothing to render and showed
none — a basket that will not say what is in it.

## Why this is an estimate and says so

A `Quote` is the priced, signed, expiring artefact a booking is made against. It needs an address
and a chosen arrival window, and it is the only number anybody is ever held to. A cart has
neither, so this cannot be that.

What it can do is apply the same rule to what is known. The cart is split into the visits the
Customer will book — one per professional, by the same `visit_item_groups` the slot picker and the
planner use — and every visit is priced by `apps.pricing.visit_price.price_visit`, the function the
priced plan uses too: its own minimum visit charge, its own platform fee, GST inside. So the cart
and the checkout differ only when something real differs — a visit the planner had to split
between two professionals because nobody was free for all of it, or a rate that changed in between.

## Why it is here and not in the serializer

Serializers render; they do not decide what money is. Keeping it out means one place computes a
price and one place shows it, and a future second surface reads this rather than reimplementing
the fee and tax rules a third time.
"""

from dataclasses import dataclass

from apps.carts.models import Cart
from apps.carts.planning import scheduling_group_key, scheduling_group_label, visit_item_groups
from apps.pricing.selectors import current_pricing_policy
from apps.pricing.visit_price import VisitPrice, platform_fee_per_visit_paise, price_visit


@dataclass(frozen=True, slots=True)
class CartVisitPrice:
    """One professional's visit in the cart: which items it covers and what it costs."""

    key: str
    label: str
    cart_item_ids: tuple[str, ...]
    price: VisitPrice


@dataclass(frozen=True, slots=True)
class CartPriceSummary:
    visits: tuple[CartVisitPrice, ...]
    task_subtotal_paise: int
    minimum_visit_adjustment_paise: int
    platform_fee_paise: int
    #: The flat fee each visit carries, to state before checkout; `None` for a percentage fee.
    platform_fee_per_visit_paise: int | None
    #: True while GST sits inside the prices; false when it is added on top of them.
    tax_inclusive: bool
    tax_paise: int
    total_paise: int
    currency: str


def cart_price_summary(cart: Cart) -> CartPriceSummary | None:
    """The cart's current cost, or `None` when it cannot be priced.

    `None` rather than zero for an empty cart or a missing policy. Zero is a price, and a cart
    that cannot be priced has not got one — rendering ₹0 would tell somebody their basket is free.
    The same goes for a cart holding a task that can no longer be booked (its configuration
    retired, its rate gone, its scope no longer valid): `visit_item_groups` refuses it, exactly as
    the planner would at checkout, and a price for a booking that cannot be made is not shown.

    Cart items are capped at `M1_CART_ITEM_LIMIT`, so the queries here are bounded by
    configuration rather than by user input.
    """

    if not cart.items.filter(removed_at__isnull=True).exists():
        return None
    policy = current_pricing_policy(code="m1-technician")
    if policy is None:
        return None
    try:
        groups = visit_item_groups(cart=cart)
    except ValueError:
        return None

    visits = tuple(
        CartVisitPrice(
            key=scheduling_group_key(entry.item.id for entry in group),
            label=scheduling_group_label(group),
            cart_item_ids=tuple(str(entry.item.id) for entry in group),
            price=price_visit(
                task_subtotal_paise=sum(entry.subtotal_paise for entry in group),
                policy=policy,
            ),
        )
        for group in groups
    )
    return CartPriceSummary(
        visits=visits,
        task_subtotal_paise=sum(visit.price.task_subtotal_paise for visit in visits),
        minimum_visit_adjustment_paise=sum(
            visit.price.minimum_adjustment_paise for visit in visits
        ),
        platform_fee_paise=sum(visit.price.platform_fee_paise for visit in visits),
        platform_fee_per_visit_paise=platform_fee_per_visit_paise(policy),
        tax_inclusive=all(visit.price.tax_inclusive for visit in visits),
        tax_paise=sum(visit.price.tax_paise for visit in visits),
        total_paise=sum(visit.price.total_paise for visit in visits),
        currency=groups[0][0].rate.currency,
    )
