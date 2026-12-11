#!/bin/sh
# Starts the SeaweedFS storage server with an S3 API on port 8333.
# The access key and secret come from .env (STORAGE_USER / STORAGE_PASSWORD).

cat > /tmp/s3.json <<JSON
{
  "identities": [
    {
      "name": "app",
      "credentials": [{ "accessKey": "$STORAGE_USER", "secretKey": "$STORAGE_PASSWORD" }],
      "actions": ["Admin", "Read", "Write", "List", "Tagging"]
    }
  ]
}
JSON

exec weed server -dir=/data -s3 -s3.port=8333 -s3.config=/tmp/s3.json
