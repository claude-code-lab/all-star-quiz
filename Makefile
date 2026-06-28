.PHONY: serve run open clean help

PORT ?= 8000
PY   := python3

help:
	@echo "all-star-quiz - make targets"
	@echo "  make serve   Start the local server on 0.0.0.0:$(PORT) (owner machine)"
	@echo "  make run     Alias for 'make serve'"
	@echo "  make open    Open the app on this machine (http://127.0.0.1:$(PORT))"
	@echo "  make clean   Remove Python caches"
	@echo ""
	@echo "  Override the port: make serve PORT=9000"
	@echo "  Players join from Chrome at http://<owner-ip>:$(PORT) on the same Wi-Fi."

serve:
	$(PY) scripts/server.py

run: serve

open:
	open http://127.0.0.1:$(PORT) 2>/dev/null || xdg-open http://127.0.0.1:$(PORT)

clean:
	rm -rf scripts/__pycache__
