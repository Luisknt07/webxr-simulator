'use strict';
// The navigation redesign was reverted; audit the actual in-world interfaces.
const {run}=require('./floating-panels.cjs');
module.exports={run};
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
