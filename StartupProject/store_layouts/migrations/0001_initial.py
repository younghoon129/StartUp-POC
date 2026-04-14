import django.contrib.gis.db.models.fields
import django.db.models.deletion
from django.db import migrations
from django.db import models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="Layout",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("code", models.SlugField(unique=True)),
                ("name", models.CharField(max_length=100)),
                ("width", models.PositiveIntegerField(default=120)),
                ("depth", models.PositiveIntegerField(default=80)),
                ("wall_height", models.PositiveIntegerField(default=18)),
                ("floor_color", models.CharField(default="#0B1220", max_length=20)),
                ("notes", models.TextField(blank=True)),
            ],
            options={"ordering": ("name",)},
        ),
        migrations.CreateModel(
            name="Fixture",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("code", models.SlugField()),
                ("name", models.CharField(max_length=100)),
                (
                    "kind",
                    models.CharField(
                        choices=[
                            ("shelf", "Shelf"),
                            ("wall", "Wall"),
                            ("aisle", "Aisle"),
                            ("counter", "Counter"),
                        ],
                        max_length=30,
                    ),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[("active", "Active"), ("moving", "Moving")],
                        default="active",
                        max_length=20,
                    ),
                ),
                ("color", models.CharField(default="#7DD3FC", max_length=20)),
                ("x", models.FloatField(default=0.0)),
                ("y", models.FloatField(default=0.0)),
                ("z", models.FloatField(default=0.0)),
                ("width", models.FloatField(default=8.0)),
                ("depth", models.FloatField(default=4.0)),
                ("height", models.FloatField(default=8.0)),
                ("rotation_y", models.FloatField(default=0.0)),
                ("floor_footprint", django.contrib.gis.db.models.fields.PolygonField(editable=False, srid=3857)),
                (
                    "layout",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="fixtures",
                        to="store_layouts.layout",
                    ),
                ),
            ],
            options={"ordering": ("name",)},
        ),
        migrations.CreateModel(
            name="Zone",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("code", models.SlugField()),
                ("name", models.CharField(max_length=100)),
                (
                    "purpose",
                    models.CharField(
                        choices=[("event", "Event"), ("pickup", "Pickup"), ("storage", "Storage")],
                        max_length=20,
                    ),
                ),
                ("color", models.CharField(default="#FF8A3D", max_length=20)),
                ("min_height", models.FloatField(default=0.0)),
                ("max_height", models.FloatField(default=12.0)),
                ("floor_area", django.contrib.gis.db.models.fields.PolygonField(srid=3857)),
                (
                    "layout",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="zones",
                        to="store_layouts.layout",
                    ),
                ),
            ],
            options={"ordering": ("name",)},
        ),
        migrations.CreateModel(
            name="ProductPlacement",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("sku", models.CharField(max_length=50)),
                ("name", models.CharField(max_length=120)),
                ("brand", models.CharField(max_length=100)),
                ("color", models.CharField(default="#F8FAFC", max_length=20)),
                (
                    "ai_sync_status",
                    models.CharField(
                        choices=[("pending", "Pending"), ("queued", "Queued"), ("synced", "Synced")],
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("x", models.FloatField(default=0.0)),
                ("y", models.FloatField(default=0.0)),
                ("z", models.FloatField(default=0.0)),
                ("width", models.FloatField(default=1.4)),
                ("depth", models.FloatField(default=1.0)),
                ("height", models.FloatField(default=0.7)),
                ("rotation_y", models.FloatField(default=0.0)),
                ("floor_position", django.contrib.gis.db.models.fields.PointField(editable=False, srid=3857)),
                (
                    "fixture",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="products",
                        to="store_layouts.fixture",
                    ),
                ),
                (
                    "layout",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="products",
                        to="store_layouts.layout",
                    ),
                ),
            ],
            options={"ordering": ("name",)},
        ),
        migrations.AddConstraint(
            model_name="fixture",
            constraint=models.UniqueConstraint(fields=("layout", "code"), name="unique_fixture_code_per_layout"),
        ),
        migrations.AddConstraint(
            model_name="zone",
            constraint=models.UniqueConstraint(fields=("layout", "code"), name="unique_zone_code_per_layout"),
        ),
        migrations.AddConstraint(
            model_name="productplacement",
            constraint=models.UniqueConstraint(fields=("layout", "sku"), name="unique_product_sku_per_layout"),
        ),
    ]
