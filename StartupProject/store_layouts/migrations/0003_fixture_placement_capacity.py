from django.db import migrations
from django.db import models


class Migration(migrations.Migration):
    dependencies = [
        ("store_layouts", "0002_layout_floorplan_image_url"),
    ]

    operations = [
        migrations.AddField(
            model_name="fixture",
            name="placement_capacity",
            field=models.PositiveIntegerField(default=12),
        ),
    ]
