import time

from django.core.management.base import BaseCommand
from django.core.management.base import CommandError
from django.db import connections
from django.db.utils import OperationalError


class Command(BaseCommand):
    help = "Wait until the default database accepts connections."

    def handle(self, *args, **options):
        self.stdout.write("Waiting for database...")
        for _ in range(30):
            try:
                connection = connections["default"]
                with connection.cursor() as cursor:
                    cursor.execute("SELECT 1")
                self.stdout.write(self.style.SUCCESS("Database is ready."))
                return
            except OperationalError:
                time.sleep(1)
        raise CommandError("Database connection failed after 30 attempts.")

