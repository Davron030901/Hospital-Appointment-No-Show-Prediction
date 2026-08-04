.PHONY: setup train test api dashboard demo docker deploy-check clean

setup:            ## install backend + frontend dependencies
	cd backend && pip install -r requirements.txt
	cd frontend && npm install

train:            ## download data, train, evaluate, refresh demo fixtures
	cd backend && python scripts/download_data.py
	cd backend && python -m src.models.train
	cd backend && python scripts/export_demo_schedule.py

test:             ## run both test suites
	cd backend && python -m pytest
	cd frontend && npm test

api:              ## serve the risk API on :8000
	cd backend && uvicorn src.api.main:app --reload

dashboard:        ## serve the dashboard on :5173
	cd frontend && npm run dev

deploy-check:     ## verify the repo is ready to deploy
	@git ls-files backend/models/noshow_pipeline.joblib | grep -q . \
	  && echo "OK  model artifact is committed" \
	  || echo "FAIL model artifact missing - run make train, then git add backend/models/"
	@test -f render.yaml && echo "OK  render.yaml present"
	@test -f frontend/vercel.json && echo "OK  vercel.json present"

docker:           ## build and run both halves
	docker compose up --build

clean:
	rm -rf backend/models/*.joblib backend/mlruns frontend/dist
