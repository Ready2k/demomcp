# Project Structure

## Monorepo Layout
```
├── bin/                         # Executable wrapper scripts
│   ├── demo-recorder-docker     # Docker-based MCP server launcher
│   └── screen-recorder-host     # Direct Node.js MCP server launcher
├── packages/
│   ├── demo-recorder-docker/    # Containerized video processing MCP server
│   └── screen-recorder-host/    # macOS screen recording MCP server
├── docs/
│   └── assets/
│       └── demos/               # Published demo assets organized by slug
└── package.json                 # Workspace root with npm workspaces
```

## Package Organization

### demo-recorder-docker/
- **Purpose**: Video processing, conversion, and asset publishing
- **Structure**: 
  - `src/index.ts` - Main MCP server implementation
  - `dist/` - Compiled JavaScript output
  - `Dockerfile` - Container configuration
  - `docs/assets/demos/` - Sample demo outputs

### screen-recorder-host/
- **Purpose**: macOS screen recording and Chrome window management
- **Structure**:
  - `index.ts` - MCP server in package root
  - `dist/` - Compiled JavaScript output

## Asset Management
- Demo assets published to `docs/assets/demos/<slug>/`
- Each demo folder contains:
  - `demo.mp4` - Processed video file
  - `demo.gif` - Optimized GIF version
  - `poster.jpg` - Video thumbnail/poster frame

## Executable Scripts
- `bin/` directory contains wrapper scripts for easy MCP server execution
- `bin/demo-recorder-docker` - Runs containerized server with volume mounts
- `bin/screen-recorder-host` - Runs compiled Node.js server directly

## Configuration Patterns
- TypeScript configs use ES2022/NodeNext for modern Node.js
- Package.json files specify ES modules with `"type": "module"`
- Binary entry points defined for CLI usage
- Docker builds target the demo-recorder-docker package specifically
- MCP servers can be configured in `.kiro/settings/mcp.json` for integration