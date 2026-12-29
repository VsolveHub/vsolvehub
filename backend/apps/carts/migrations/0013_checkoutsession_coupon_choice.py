from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("carts", "0012_tax_inclusive_and_tax_lines")]  # noqa: RUF012

    operations = [  # noqa: RUF012
        migrations.AddField(
            model_name="checkoutsession",
            name="coupon_code",
            field=models.CharField(blank=True, max_length=20),
        ),
        migrations.AddField(
            model_name="checkoutsession",
            name="coupon_discount_paise",
            field=models.PositiveBigIntegerField(default=0),
        ),
        migrations.AddConstraint(
            model_name="checkoutsession",
            constraint=models.CheckConstraint(
                condition=(
                    models.Q(coupon_code="", coupon_discount_paise=0)
                    | (~models.Q(coupon_code="") & models.Q(coupon_discount_paise__gt=0))
                ),
                name="carts_checkout_coupon_pair",
            ),
        ),
    ]
