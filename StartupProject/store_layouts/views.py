import os

from django.shortcuts import render

def index(request):
    return render(
        request,
        "store_layouts/index.html",
        {
            "frontend_url": os.getenv("FRONTEND_URL", "http://localhost:5173"),
            "admin_username": os.getenv("DJANGO_SUPERUSER_USERNAME", "admin"),
            "admin_password": os.getenv("DJANGO_SUPERUSER_PASSWORD", "admin1234"),
        },
    )
