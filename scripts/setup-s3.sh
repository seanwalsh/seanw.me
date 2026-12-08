#!/usr/bin/env bash
# One-time AWS setup for /tycho/files: a private bucket, upload CORS, and the Amplify compute role.
# Usage: scripts/setup-s3.sh <bucket-name> <amplify-app-id> [region]
# Needs an AWS profile that may manage S3, IAM and Amplify.
set -euo pipefail

BUCKET=${1:?bucket name}
APP_ID=${2:?Amplify app id}
REGION=${3:-us-east-1}
ROLE=seanw-me-amplify-compute

if [ "$REGION" = us-east-1 ]; then
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION"
else
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration "LocationConstraint=$REGION"
fi

aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws s3api put-bucket-cors --bucket "$BUCKET" --cors-configuration '{
  "CORSRules": [{
    "AllowedOrigins": ["https://seanw.me", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3000
  }]
}'

aws iam create-role --role-name "$ROLE" --assume-role-policy-document '{
  "Version": "2012-10-17",
  "Statement": [{ "Effect": "Allow", "Principal": { "Service": "amplify.amazonaws.com" }, "Action": "sts:AssumeRole" }]
}'

aws iam put-role-policy --role-name "$ROLE" --policy-name files-bucket --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Action\": [\"s3:GetObject\", \"s3:PutObject\", \"s3:DeleteObject\", \"s3:AbortMultipartUpload\", \"s3:ListMultipartUploadParts\"],
    \"Resource\": \"arn:aws:s3:::$BUCKET/files/*\"
  }]
}"

ARN=$(aws iam get-role --role-name "$ROLE" --query Role.Arn --output text)
aws amplify update-app --app-id "$APP_ID" --region "${AMPLIFY_REGION:-$REGION}" --compute-role-arn "$ARN" >/dev/null

echo "Done. Set FILES_S3_BUCKET=$BUCKET and FILES_S3_REGION=$REGION in Amplify and .env.local, then redeploy."
