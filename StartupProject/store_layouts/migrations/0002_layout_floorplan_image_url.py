from django.db import migrations
from django.db import models


class Migration(migrations.Migration):
    dependencies = [
        ("store_layouts", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="layout",
            name="floorplan_image_url",
            field=models.CharField(blank=True, max_length=255),
        ),
    ]
