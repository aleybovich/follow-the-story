# Build stage
FROM golang:1.25-alpine AS builder

WORKDIR /app

# Copy go mod and download dependencies
COPY go.mod ./
RUN go mod download

# Copy source code
COPY main.go ./

# Build the application
RUN go build -o eng-tts main.go

# Final stage
FROM alpine:latest

WORKDIR /root/

# Build info for cache busting and display
ARG BUILD_NUM=dev
ARG BUILD_TIME=unknown
ENV BUILD_NUM=${BUILD_NUM}
ENV BUILD_TIME=${BUILD_TIME}

# Copy the binary from the builder stage
COPY --from=builder /app/eng-tts .

# Copy static files and data
COPY html ./html
COPY data ./data

# Expose the port
EXPOSE 8080

# Run the application
CMD ["./eng-tts"]
