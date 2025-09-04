# bom2dependency

A simple tool to find and resolve dependencies from a Bill of Materials (BOM) file.

## Features
- Parse BOM files to extract dependencies
- Output dependencies in a readable format
- Easily integrate with other tools or CI pipelines

## Getting Started

### Prerequisites
- Node.js (>= 16.x)
- npm or yarn

### Installation
Clone the repository and install dependencies:
```fish
git clone git@github.com:sshaaf/find-bom-dependencies.git
cd bom2dependency
npm install
```

### Usage
Run the tool with your BOM file:
```fish
npm start -- <path-to-bom-file>
```
Or directly with ts-node:
```fish
npx ts-node index.ts <path-to-bom-file>
```

## Project Structure
- `index.ts` — Main entry point
- `package.json` — Project metadata and scripts
- `tsconfig.json` — TypeScript configuration

## Contributing
Pull requests are welcome! For major changes, please open an issue first to discuss what you would like to change.

## License
MIT
