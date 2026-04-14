from django.contrib import admin
from django.urls import path

from config.api import api
from store_layouts.views import index

urlpatterns = [
    path("", index, name="home"),
    path("admin/", admin.site.urls),
    path("api/", api.urls),
]
