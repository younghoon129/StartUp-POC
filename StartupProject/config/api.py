from ninja import NinjaAPI

from store_layouts.api import router as layouts_router
from store_layouts.api import tasks_router

api = NinjaAPI(
    title="Retail Layout Stack Demo",
    version="1.0.0",
    docs_url="/docs",
)


@api.get("/health", tags=["health"])
def healthcheck(request):
    return {"status": "ok"}


api.add_router("/layouts", layouts_router)
api.add_router("/tasks", tasks_router)

