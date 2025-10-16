# Technology Stack

## Core Technologies
- **TypeScript**: ES2022 target with NodeNext modules
- **Node.js**: ES modules with `type: "module"` in package.json
- **Model Context Protocol (MCP)**: `@modelcontextprotocol/sdk` for server implementation
- **Zod**: Schema validation and parsing
- **Docker**: Containerization for the demo recorder service

## External Dependencies
- **ffmpeg**: Video processing, conversion, and frame extraction
- **gifsicle**: GIF optimization
- **AVFoundation** (macOS): Screen recording via ffmpeg
- **AppleScript** (macOS): Chrome window positioning

## Build System
- **npm workspaces**: Monorepo structure with `packages/*`
- **TypeScript compiler**: Direct `tsc` compilation to `dist/` directory
- **Docker**: Multi-stage builds for containerized deployment

## Common Commands

### Development
```bash
# Build all packages
npm run build

# Build individual package
cd packages/[package-name] && npm run build

# Start services
cd packages/[package-name] && npm start
```

### Docker Operations
```bash
# Build Docker image
npm run start:docker

# Run one-shot processing
npm run run:docker:oneshot
```

### MCP Server Execution
```bash
# Run demo recorder (Docker-based)
./bin/demo-recorder-docker

# Run screen recorder (Node.js-based)
./bin/screen-recorder-host
```

### Package Structure
- Source files in `src/` (demo-recorder-docker) or root (screen-recorder-host)
- Compiled output in `dist/`
- Binary entry points defined in `package.json` bin field