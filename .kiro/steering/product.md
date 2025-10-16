# Product Overview

DemoMCP is a Model Context Protocol (MCP) service for recording and processing demonstration videos. The project provides two main components:

- **Demo Recorder Docker**: A containerized MCP server that converts, optimizes, and publishes video demonstrations with tools for video processing (ffmpeg), GIF generation, and asset publishing for documentation sites
- **Screen Recorder Host**: A macOS-specific MCP server that handles screen recording using AVFoundation, with Chrome window positioning and region-based recording capabilities

The system is designed to create polished demo videos and GIFs for documentation, with automated workflows that handle the entire pipeline from raw recordings to published assets ready for MkDocs integration.