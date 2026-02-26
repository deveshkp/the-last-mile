#!/bin/bash

echo "📋 Showing logs for Pipeline QA services..."
echo "Press Ctrl+C to exit"
echo ""

# Show logs for all services
docker-compose -f docker-compose.prod.yml logs -f --tail=100
