import prompts from 'prompts';
import { exec } from 'child_process';
import { writeFile, unlink, readFile } from 'fs/promises';
import { parseStringPromise } from 'xml2js';
import chalk from 'chalk';
import ora from 'ora';
import path from 'path';

// --- Type Definitions ---
interface Dependency {
    groupId: string;
    artifactId: string;
    version: string;
    scope?: string;
}

interface BomCoordinates {
    groupId: string;
    artifactId: string;
}

// --- Constants ---
const FRAMEWORK_BOMS: Record<string, BomCoordinates> = {
    'quarkus': { groupId: 'io.quarkus.platform', artifactId: 'quarkus-bom' },
    'spring-boot': { groupId: 'org.springframework.boot', artifactId: 'spring-boot-dependencies' },
};
const TEMP_POM_FILENAME = 'inspector.xml';
const TEMP_OUTPUT_FILENAME = 'effective-pom.xml';

/**
 * Checks if Maven is installed and available in the system's PATH.
 */
async function isMavenInstalled(): Promise<boolean> {
    return new Promise((resolve) => {
        exec('mvn --version', (error) => {
            resolve(!error);
        });
    });
}

/**
 * Generates the content for a temporary pom.xml file.
 */
function createPomContent(groupId: string, artifactId: string, version: string): string {
    return `
<project>
    <modelVersion>4.0.0</modelVersion>
    <groupId>inspector</groupId>
    <artifactId>inspector</artifactId>
    <version>1</version>
    <dependencyManagement>
        <dependencies>
            <dependency>
                <groupId>${groupId}</groupId>
                <artifactId>${artifactId}</artifactId>
                <version>${version}</version>
                <type>pom</type>
                <scope>import</scope>
            </dependency>
        </dependencies>
    </dependencyManagement>
</project>
    `.trim();
}

/**
 * Executes the Maven command to get the effective POM by writing it to a file.
 * @param pomPath The path to the temporary POM file.
 * @param outputPath The path where Maven should write the effective POM.
 */
async function getEffectivePom(pomPath: string, outputPath: string): Promise<string> {
    const command = `mvn -f "${pomPath}" help:effective-pom -Doutput="${outputPath}"`;
    return new Promise((resolve, reject) => {
        exec(command, (error, stdout, stderr) => {
            if (error) {
                if (stderr.includes('Failed to read artifact descriptor')) {
                    return reject(new Error(`Maven could not find the BOM. Please check the Group ID, Artifact ID, and Version.\nDetails: ${stderr}`));
                }
                return reject(new Error(`Maven execution failed: ${stderr}`));
            }
            // If the command succeeds, read the output file
            readFile(outputPath, 'utf-8')
                .then(resolve)
                .catch(reject);
        });
    });
}


/**
 * Parses the effective POM XML and extracts dependencies.
 * @param xmlString The XML content of the effective POM.
 */
async function parseDependenciesFromXml(xmlString: string): Promise<Dependency[]> {
    try {
        const parsedXml = await parseStringPromise(xmlString);
        
        // The full effective-pom nests dependencyManagement inside the project tag.
        const deps = parsedXml.project?.dependencyManagement?.[0]?.dependencies?.[0]?.dependency;
        if (!deps) {
            return [];
        }

        return deps.map((dep: any) => ({
            groupId: dep.groupId?.[0] || 'N/A',
            artifactId: dep.artifactId?.[0] || 'N/A',
            version: dep.version?.[0] || 'N/A',
            scope: dep.scope?.[0]
        })).sort((a: Dependency, b: Dependency) => 
               a.groupId.localeCompare(b.groupId) || a.artifactId.localeCompare(b.artifactId)
        );
    } catch (e) {
        console.error(chalk.red('Failed to parse Maven XML output.'));
        throw e;
    }
}

/**
 * Displays the list of dependencies in a formatted table.
 */
function displayDependencies(dependencies: Dependency[]): void {
    if (dependencies.length === 0) {
        console.log(chalk.yellow('No managed dependencies found in this BOM.'));
        return;
    }

    console.log(chalk.bold.blue(`\n--- Found ${dependencies.length} Managed Dependencies ---\n`));
    
    // Simple table layout
    const maxGroupId = Math.max(...dependencies.map(d => d.groupId.length), 'Group ID'.length);
    const maxArtifactId = Math.max(...dependencies.map(d => d.artifactId.length), 'Artifact ID'.length);

    console.log(
      chalk.bold.underline(
        'Group ID'.padEnd(maxGroupId) + ' | ' +
        'Artifact ID'.padEnd(maxArtifactId) + ' | ' +
        'Version'
      )
    );

    dependencies.forEach(dep => {
        console.log(
            dep.groupId.padEnd(maxGroupId) + ' | ' +
            chalk.green(dep.artifactId.padEnd(maxArtifactId)) + ' | ' +
            chalk.yellow(dep.version)
        );
    });
}


/**
 * Main application function.
 */
async function main() {
    console.log(chalk.bold.cyan('Welcome to the Java BOM Dependency Inspector!'));
    
    if (!(await isMavenInstalled())) {
        console.error(chalk.red('Error: Maven is not installed or not found in your PATH.'));
        console.log(chalk.yellow('Please install Maven and ensure it is accessible from your terminal.'));
        return;
    }

    try {
        const response = await prompts([
            {
                type: 'select',
                name: 'framework',
                message: 'Select a framework or choose Custom:',
                choices: [
                    { title: 'Quarkus', value: 'quarkus' },
                    { title: 'Spring Boot', value: 'spring-boot' },
                    { title: 'Custom', value: 'custom' },
                ],
            },
            {
                type: prev => prev === 'custom' ? 'text' : null,
                name: 'groupId',
                message: 'Enter the custom Group ID:'
            },
            {
                type: prev => prev === 'custom' ? 'text' : null,
                name: 'artifactId',
                message: 'Enter the custom Artifact ID:'
            },
            {
                type: 'text',
                name: 'version',
                message: 'Enter the BOM version:',
            },
        ]);

        if (!response.framework || !response.version) {
             console.log(chalk.yellow('Operation cancelled.'));
             return;
        }

        let bomCoords: BomCoordinates;
        if (response.framework === 'custom') {
            if (!response.groupId || !response.artifactId) {
                console.log(chalk.red('Group ID and Artifact ID are required for custom BOMs.'));
                return;
            }
            bomCoords = { groupId: response.groupId, artifactId: response.artifactId };
        } else {
            bomCoords = FRAMEWORK_BOMS[response.framework];
        }

        const pomContent = createPomContent(bomCoords.groupId, bomCoords.artifactId, response.version);
        const tempPomPath = path.resolve(process.cwd(), TEMP_POM_FILENAME);
        const tempOutputPath = path.resolve(process.cwd(), TEMP_OUTPUT_FILENAME);
        await writeFile(tempPomPath, pomContent);

        const spinner = ora('Fetching and parsing BOM with Maven... (this might take a minute)').start();
        
        try {
            const effectivePomXml = await getEffectivePom(tempPomPath, tempOutputPath);
            const dependencies = await parseDependenciesFromXml(effectivePomXml);
            spinner.succeed(chalk.green('Successfully inspected BOM!'));
            displayDependencies(dependencies);
        } finally {
            spinner.stop();
             // Cleanup both temporary files
            await Promise.all([
                unlink(tempPomPath).catch(() => {}),
                unlink(tempOutputPath).catch(() => {})
            ]);
        }

    } catch (error) {
        let errorMessage = 'An unknown error occurred.';
        if (error instanceof Error) {
            errorMessage = error.message;
        } else if (typeof error === 'string') {
            errorMessage = error;
        }
        console.error(`\n${chalk.red.bold('An error occurred:')}\n${errorMessage}`);
    }
}

main();

