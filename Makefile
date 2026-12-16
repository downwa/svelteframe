.PHONY: dev build docker-build docker-run

dev:
	bun run dev

build:
	bun run build

docker-build:
	docker build -t svelteframe .

docker-run:
	docker run --rm -p 3000:3000 --env-file .env -v svelteframe-data:/app/data svelteframe
