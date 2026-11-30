'use strict';
// Production server boundaries are also used in development. Rebuild explicitly
// while working; do not expose a repository-root webpack development server.
const {spawnSync}=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const build=spawnSync(process.execPath,[path.join(__dirname,'build.cjs')],{cwd:root,stdio:'inherit',windowsHide:true});if(build.status!==0)process.exit(build.status||1);
require('../dev/serve-local.cjs').startLocal().then(runtime=>{for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>runtime.stop());}).catch(error=>{console.error(error.message);process.exitCode=1;});
