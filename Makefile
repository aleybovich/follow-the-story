.PHONY: run build clean

run:
	@go build -o eng-tts main.go && ./eng-tts

build:
	go build -o eng-tts main.go

clean:
	rm -f eng-tts

deploy:
	fly deploy --build-arg BUILD_NUM=$$(date +%s) --build-arg BUILD_TIME="$$(date +'%b %d, %Y at %H:%M:%S')"