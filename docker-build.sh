#!/bin/bash
set -e

echo "🐳 Building Docker image for Pipeline QA..."
echo ""

# Build the Docker image
docker build -t pipeline-qa:latest .

echo ""
echo "✅ Build complete!"
echo "📦 Image: pipeline-qa:latest"
echo ""
echo "Next steps:"
echo "  1. Run './docker-deploy.sh' to deploy"
echo "  2. Or manually: docker-compose -f docker-compose.prod.yml up -d"
