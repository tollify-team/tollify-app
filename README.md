# Tollify
A web-based toll notification and awareness dashboard that gives commuters, long-distance drivers, and fleet operators one consolidated view of tolls across multiple state agencies.

**Tech stack:** React (frontend) + Django / Django REST Framework (backend)

---

## Project Structure

```
tollify-app/
├── backend/
│   ├── venv/                 
│   ├── core/                  # Django app: models, views, URLs
│   ├── tollify_backend/       # Django project: settings, main URLs
│   ├── manage.py
│   ├── requirements.txt
│   └── db.sqlite3             
├── frontend/
│   ├── src/
│   ├── package.json
│   └── node_modules/          
├── .gitignore
└── README.md
```

---

## Prerequisites

Install these once per machine before doing anything else:

- **Python 3.11+** — [python.org/downloads](https://www.python.org/downloads/)
- **Node.js LTS** (includes npm) — [nodejs.org](https://nodejs.org/)
- **Git** — [git-scm.com](https://git-scm.com/)

Check your versions:
```bash
python3 --version
node --version
git --version
```

---

## 1. Clone the repository

```bash
git clone https://github.com/tollify-team/tollify-app.git
cd tollify-app
```

---

## 2. Backend setup (Django)

**Step 1 — Navigate into the backend folder:**
```bash
cd backend
```

**Step 2 — Create a virtual environment:**
```bash
python3 -m venv venv
```

**Step 3 — Activate it:**

- Mac/Linux:
  ```bash
  source venv/bin/activate
  ```
- Windows (PowerShell):
  ```powershell
  venv\Scripts\activate
  ```

You'll know it worked if you see `(venv)` at the start of your terminal prompt.

**Step 4 — Install the required packages:**
```bash
pip install -r requirements.txt
```

**Step 5 — Apply database migrations:**
```bash
python manage.py migrate
```

**Step 6 — Run the backend server:**
```bash
python manage.py runserver
```

**Step 7 — Verify it worked:**

Open **http://127.0.0.1:8000/** in your browser. You should see Django's default "The install worked successfully!" page.

Then check the test API endpoint at **http://127.0.0.1:8000/api/health/** — it should return:
```json
{"status": "OK"}
```

Leave this terminal window running — do not close it while working on the frontend.

---

## 3. Frontend setup (React)

**Step 1 — Open a new terminal tab**, then navigate to the frontend folder from the project root:
```bash
cd frontend
```

**Step 2 — Install dependencies:**
```bash
npm install
```

**Step 3 — Run the frontend server:**
```bash
npm run dev
```

**Step 4 — Verify it worked:**

Open **http://localhost:5173/** in your browser. You should see the Tollify page load and display:

```
Backend status: OK
```

If you see a CORS error instead, make sure the Django server is running first (Step 2, Backend setup) — the frontend needs the backend to be up to display anything.

---

## 4. Running the project day-to-day

Every time you work on the project, you need **two terminal tabs running at once**:

| Terminal 1 (Backend) | Terminal 2 (Frontend) |
|---|---|
| `cd backend` | `cd frontend` |
| `venv\Scripts\activate` (Windows) or `source venv/bin/activate` (Mac/Linux) | — |
| `python manage.py runserver` | `npm run dev` |

Backend runs at `http://127.0.0.1:8000/`
Frontend runs at `http://localhost:5173/`

---

## 5. If you install a new package

**Backend (Python):** after `pip install <package>`, update the shared list so teammates get it too:
```bash
pip freeze > requirements.txt
```

**Frontend (Node):** `npm install <package>` already updates `package.json` automatically — no extra step needed.

Commit and push the updated `requirements.txt` / `package.json` so everyone stays in sync.

---

## Troubleshooting

| Problem | Likely fix |
|---|---|
| `You have unapplied migrations` warning | Run `python manage.py migrate` |
| CORS error in browser console | Confirm Django is running, and that `CORS_ALLOWED_ORIGINS` in `settings.py` includes `http://localhost:5173` |
| `ModuleNotFoundError` in Django | Make sure your venv is activated, then run `pip install -r requirements.txt` again |
| React page won't load / blank screen | Make sure you ran `npm install` before `npm run dev` |
| "Cannot rename... path or device name" (Windows) | Use `Move-Item` instead of `Rename-Item` when moving/renaming folders in PowerShell |