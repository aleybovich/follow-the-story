.PHONY: run build clean

run:
	go run main.go

build:
	go build -o eng-tts main.go

clean:
	rm -f eng-tts

deploy:
	fly deploy