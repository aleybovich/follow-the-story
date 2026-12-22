.PHONY: run build clean test

run:
	@go build -o eng-tts main.go && ./eng-tts

build:
	go build -o eng-tts main.go

clean:
	rm -f eng-tts

deploy:
	fly deploy --build-arg BUILD_NUM=$$(date +%s) --build-arg BUILD_TIME="$$(date +'%b %d, %Y at %H:%M:%S')"
test:
	go test ./...
	node --test js_test/*.test.js
