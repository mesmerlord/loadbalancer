FROM alpine:3
RUN apk add --no-cache curl jq
COPY fetch.sh /usr/local/bin/fetch.sh
RUN chmod +x /usr/local/bin/fetch.sh
ENTRYPOINT ["/usr/local/bin/fetch.sh"]
