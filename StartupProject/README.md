# Retail Layout 3D Demo

This repository is a hands-on demo for a retail layout stack built with:

- Python
- Django + Django Ninja
- PostgreSQL + PostGIS + GeoDjango
- Celery + Redis
- React 19 + Vite + TypeScript + Tailwind CSS + Three.js

The demo shows how a floorplan-based 3D store scene can be rendered in the browser, updated through an API, stored in PostgreSQL, and rebalanced asynchronously with Celery.

## Architecture

```text
React + Three.js
  -> Django Ninja API
  -> PostgreSQL
  -> PostGIS floor-level spatial queries

Async placement work
  -> Redis broker/result backend
  -> Celery worker
  -> PostgreSQL updates
```

## 3D Data Model

The demo uses pragmatic 3D scene data instead of full database-side solid geometry.

- `Layout`
  - Store bounds: `width`, `depth`, `wall_height`
  - Floorplan texture: `floorplan_image_url`
- `Fixture`
  - 3D transform: `x`, `y`, `z`, `width`, `depth`, `height`, `rotation_y`
  - PostGIS floor footprint: `floor_footprint`
- `Zone`
  - Floor polygon: `floor_area`
  - Height range: `min_height`, `max_height`
- `ProductPlacement`
  - 3D transform: `x`, `y`, `z`, `width`, `depth`, `height`, `rotation_y`
  - PostGIS floor point: `floor_position`

This lets the frontend render a real 3D scene while the backend still uses PostGIS for floor-level zone queries and nearest-fixture calculations.

The current seed data is based directly on `nike.png`. The image is served from `frontend/public/floorplans/nike.png`, mapped onto a `192 x 108` Three.js floor using a simple `10px = 1 unit` scale from the original `1920 x 1080` drawing. Editable 3D fixtures and products are manually approximated on top of that raster image.

## Main Flows

### Scene Query

```text
Browser
  -> GET /api/layouts/gangnam-popup-3d/scene
  -> Django Ninja
  -> services.py
  -> PostgreSQL/PostGIS
  -> JSON scene payload
```

### Product Interaction

```text
React + Three.js
  -> drag product on the floor, or click a target fixture
  -> PATCH /api/layouts/{layout_code}/products/{product_id}/placement
  -> Django saves the new transform
  -> reload scene
```

### Fixture Interaction

```text
React + Three.js
  -> drag a shelf, counter, wall, or aisle
  -> PATCH /api/layouts/{layout_code}/fixtures/{fixture_id}/placement
  -> Django saves the new fixture transform
  -> products attached to that fixture move with it
```

### Async Rebalance

```text
React
  -> POST /api/layouts/{layout_code}/zones/{zone_code}/rebalance
  -> Celery task queued in Redis
  -> worker rearranges products onto fixtures
  -> GET /api/tasks/{task_id}
  -> frontend refreshes scene
```

## Project Layout

```text
config/
  settings.py        Django, PostGIS, Celery settings
  api.py             Ninja API registration
store_layouts/
  models.py          3D scene models + GeoDjango floor fields
  schemas.py         Ninja request/response schemas
  services.py        query, transform, placement logic
  api.py             HTTP endpoints
  tasks.py           Celery background jobs
  admin.py           Django admin configuration
  views.py           backend landing page
  templates/
  management/commands/
    wait_for_db.py
    ensure_admin.py
    seed_demo.py
frontend/
  src/App.tsx        demo dashboard UI
  src/components/StoreScene.tsx
                    Three.js scene and interactions
  src/api.ts         frontend API client
docker-compose.yml   full local stack
```

## Important Endpoints

- `GET /api/health`
- `GET /api/layouts`
- `GET /api/layouts/gangnam-popup-3d/scene`
- `GET /api/layouts/gangnam-popup-3d/zones/event-zone/products`
- `GET /api/layouts/gangnam-popup-3d/products/{product_id}/nearest-fixture`
- `POST /api/layouts/gangnam-popup-3d/fixtures`
- `PATCH /api/layouts/gangnam-popup-3d/fixtures/{fixture_id}/placement`
- `DELETE /api/layouts/gangnam-popup-3d/fixtures/{fixture_id}`
- `POST /api/layouts/gangnam-popup-3d/products`
- `PATCH /api/layouts/gangnam-popup-3d/products/{product_id}/placement`
- `DELETE /api/layouts/gangnam-popup-3d/products/{product_id}`
- `POST /api/layouts/gangnam-popup-3d/zones/event-zone/rebalance`
- `GET /api/tasks/{task_id}`

## Run Locally

Docker Desktop or Docker Engine must be running.

```bash
docker compose up --build
```

## URLs

- Frontend: `http://localhost:5173/`
- Django landing page: `http://localhost:8000/`
- Swagger: `http://localhost:8000/api/docs`
- Django admin: `http://localhost:8000/admin/`

Default admin account:

- Username: `admin`
- Password: `admin1234`

## What To Try

1. Open the 3D frontend and orbit around the store scene.
2. Click a product to inspect it.
3. Drag a product across the floor and watch the placement persist.
4. Drag a fixture and watch attached products move with it.
5. Add or delete fixtures and products from the side panel.
6. Select a product, then click a fixture to snap the product onto it.
7. Run async rebalance and watch the task status update.
8. Open Swagger and Django admin to inspect the backend side.

## Notes

- The demo stores 3D transforms in PostgreSQL and uses PostGIS only for floor-level geometry work.
- Because the initial migration was rewritten for the 3D schema, use `docker compose down -v` if you need a clean reset.
- The Celery worker currently runs as root inside the demo container. That is acceptable for a local demo, but not for production.
