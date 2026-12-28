// Standalone local test build. No SDK downloads, Gradle plugins or remote signing.
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = resolve(root, '../../data/qa-studio/android-capture');
const {JAVA_HOME,ANDROID_HOME,ANDROID_JAR,ANDROID_BUILD_TOOLS} = process.env;
if (!JAVA_HOME || (!ANDROID_HOME && !(ANDROID_JAR && ANDROID_BUILD_TOOLS)))
    throw Error('Configura JAVA_HOME y ANDROID_HOME. Se necesita JDK 17 y Android SDK 36.');
const tools = ANDROID_BUILD_TOOLS || join(ANDROID_HOME, 'build-tools/36.0.0');
const android = ANDROID_JAR || join(ANDROID_HOME, 'platforms/android-36/android.jar');
const bin = name => name + (process.platform === 'win32' ? '.exe' : '');
mkdirSync(out, {recursive:true});
const work = mkdtempSync(join(out,'build-'));
for (const dir of ['classes','dex']) mkdirSync(join(work,dir));
const run = (file, ...args) => execFileSync(file, args, {cwd:work, stdio:'inherit', windowsHide:true});
const java = (name,...args) => run(join(JAVA_HOME,'bin',bin(name)),...args);
const tool = (name,...args) => run(join(tools,bin(name)),...args);
const signer = (...args) => java('java','-jar',join(tools,'lib/apksigner.jar'),...args);

tool('aapt2','compile','--dir',join(root,'res'),'-o','res.zip');
tool('aapt2','link','-o','base.apk','-I',android,'--manifest',join(root,'AndroidManifest.xml'),'res.zip');
java('javac','-encoding','UTF-8','--release','8','-classpath',android,'-d','classes',
    join(root,'src/CaptureActivity.java'),join(root,'src/WindowRecorder.java'));
java('jar','cf','classes.jar','-C','classes','.');
java('java','-cp',join(tools,'lib/d8.jar'),'com.android.tools.r8.D8',
    '--min-api','29','--lib',android,'--output','dex','classes.jar');
java('jar','uf','base.apk','-C','dex','classes.dex');
tool('zipalign','-f','4','base.apk','aligned.apk');

const store = join(out,'local.p12'), password = join(out,'local.password');
if (!existsSync(store) && !existsSync(password))
    writeFileSync(password, randomBytes(32).toString('hex'), {flag:'wx',mode:0o600});
process.env.SMARTTWIN_LOCAL_PASS = readFileSync(password, 'utf8').trim();
if (!existsSync(store)) java('keytool','-genkeypair','-keystore',store,'-storetype','PKCS12',
    '-storepass:env','SMARTTWIN_LOCAL_PASS','-keyalg','RSA','-keysize','2048','-validity','3650',
    '-alias','smarttwin','-dname','CN=SmartTwin local test');
const apk = join(out,'SmartTwin-Camara.apk');
signer('sign','--ks',store,'--ks-pass','env:SMARTTWIN_LOCAL_PASS','--out',apk,'aligned.apk');
signer('verify','--verbose',apk);
console.log(apk);
