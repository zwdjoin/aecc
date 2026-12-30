#!/usr/bin/env node
import { runCli } from '../server/cli.ts';

process.exitCode = await runCli(process.argv.slice(2));
