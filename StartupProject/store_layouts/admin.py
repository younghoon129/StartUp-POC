from django.contrib import admin

from store_layouts.models import Fixture
from store_layouts.models import Layout
from store_layouts.models import ProductPlacement
from store_layouts.models import Zone

admin.site.site_header = "Retail Layout Stack Demo"
admin.site.site_title = "Retail Layout Stack Demo"


@admin.register(Layout)
class LayoutAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "width", "depth", "wall_height", "floorplan_image_url", "updated_at")
    search_fields = ("name", "code")
    readonly_fields = ("created_at", "updated_at")


@admin.register(Fixture)
class FixtureAdmin(admin.ModelAdmin):
    list_display = ("name", "layout", "kind", "status", "placement_capacity", "x", "y", "z", "updated_at")
    list_filter = ("kind", "status", "layout")
    search_fields = ("name", "code")
    readonly_fields = ("created_at", "updated_at", "floor_footprint")


@admin.register(Zone)
class ZoneAdmin(admin.ModelAdmin):
    list_display = ("name", "layout", "purpose", "min_height", "max_height", "updated_at")
    list_filter = ("purpose", "layout")
    search_fields = ("name", "code")
    readonly_fields = ("created_at", "updated_at")


@admin.register(ProductPlacement)
class ProductPlacementAdmin(admin.ModelAdmin):
    list_display = ("sku", "name", "layout", "fixture", "x", "y", "z", "ai_sync_status", "updated_at")
    list_filter = ("ai_sync_status", "layout", "brand")
    search_fields = ("sku", "name", "brand")
    readonly_fields = ("created_at", "updated_at", "floor_position")
