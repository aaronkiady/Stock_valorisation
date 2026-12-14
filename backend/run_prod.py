from waitress import serve
from app import create_app

app = create_app()
print("🚀 Backend en production sur http://0.0.0.0:5880")
serve(app, host="0.0.0.0", port=5880, threads=8)