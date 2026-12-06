#include "../Engine.h"
#include "StudioWavPresetData.h"
#include "MobileTests.h"
#include <jni.h>
#include <deque>
#include <future>
#include <set>

// The existing StudioWav editor is packaged unchanged. This host replaces the
// Electron audio process with the same C++ Engine and Android's Oboe device.
namespace sw::mobile {
namespace {
JavaVM* vm=nullptr;
jobject activity=nullptr;
juce::CriticalSection activityLock, filesLock;
std::map<String,juce::File> exportedFiles;
String fromJava(JNIEnv* env,jstring value) {
  if(!value)return {};
  const auto* chars=env->GetStringChars(value,nullptr);
  const auto* start=reinterpret_cast<const juce::CharPointer_UTF16::CharType*>(chars);
  String result(juce::CharPointer_UTF16(start),juce::CharPointer_UTF16(start+env->GetStringLength(value)));
  env->ReleaseStringChars(value,chars);return result;
}
jstring toJava(JNIEnv* env,const String& value) {
  auto text=value.toUTF16();return env->NewString(reinterpret_cast<const jchar*>(text.getAddress()),(jsize)(text.sizeInBytes()/2-1));
}
void emit(const String& event,const var& payload) {
  const juce::ScopedLock lock(activityLock);if(!vm||!activity)return;
  JNIEnv* env=nullptr;const bool attached=vm->GetEnv(reinterpret_cast<void**>(&env),JNI_VERSION_1_6)==JNI_EDETACHED;
  if(attached&&vm->AttachCurrentThread(&env,nullptr)!=JNI_OK)return;
  auto cls=env->GetObjectClass(activity);auto method=env->GetMethodID(cls,"nativeEvent","(Ljava/lang/String;Ljava/lang/String;)V");
  auto name=toJava(env,event),json=toJava(env,juce::JSON::toString(payload,true));
  if(method)env->CallVoidMethod(activity,method,name,json);
  if(env->ExceptionCheck())env->ExceptionClear();
  env->DeleteLocalRef(name);env->DeleteLocalRef(json);env->DeleteLocalRef(cls);
  if(attached)vm->DetachCurrentThread();
}
juce::File dataDirectory() {return juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory).getChildFile("files");}
String registerFile(const juce::File& file) {
  const juce::ScopedLock lock(filesLock);auto id=juce::Uuid().toString();exportedFiles[id]=file;return id;
}
var bundled() {
  const auto bank=juce::JSON::parse(String::fromUTF8(swpresets::instruments_json)),descriptions=juce::JSON::parse(String::fromUTF8(swpresets::descriptors));
  var result(juce::Array<var>{});
  for(auto id:{"piano","kick","triple","fm","pluck"}) {
    auto instrument=bank[id];var presets(juce::Array<var>{});for(auto& preset:*instrument["presets"].getArray())presets.append(preset["name"]);
    auto xml=juce::parseXML(descriptions[id].toString());
    result.append(object({{"bundledId",id},{"name",xml->getStringAttribute("name")},{"manufacturer","StudioWav"},
      {"instrument",true},{"description",descriptions[id]},{"path","studiowav-bundled:"+String(id)},
      {"presetNames",presets},{"category",instrument["category"]}}));
  }return result;
}
struct Request {String id,command;var args;};
class AudioHost final : public juce::Thread {
public:
  AudioHost():Thread("StudioWav command worker"), engine(std::make_unique<Engine>()) {startThread();}
  ~AudioHost() override {signalThreadShouldExit();wake.signal();stopThread(-1);}
  void enqueue(Request request) {const juce::ScopedLock lock(queueLock);queue.push_back(std::move(request));wake.signal();}
  void lifecycle(bool active) {enqueue({{},active?"resumeDevice":"pauseDevice",object({})});}
private:
  juce::CriticalSection queueLock;
  juce::WaitableEvent wake;
  std::deque<Request> queue;
  std::unique_ptr<Engine> engine;
  bool foreground=true, initialized=false;
  juce::File recording;
  var call(const String& command,const var& args=object({})) {return engine->command(object({{"command",command},{"args",args}}));}
  void initialiseAudio() {
    call("init");if(initialized)return;initialized=true;
    auto file=dataDirectory().getChildFile("audio-settings.json");auto settings=juce::JSON::parse(file);
    if(settings.isObject())try{call("configure",settings);if(settings["midiDevice"].toString().isNotEmpty())call("midi",object({{"deviceId",settings["midiDevice"]}}));}catch(...){/* System output remains available after a disconnected device. */}
  }
  void saveSettings() {
    auto settings=call("devices");auto file=dataDirectory().getChildFile("audio-settings.json");file.getParentDirectory().createDirectory();juce::TemporaryFile temp(file);
    if(temp.getFile().replaceWithText(juce::JSON::toString(settings)))temp.overwriteTargetFileWithTemporary();
  }
  var execute(Request& request) {
    auto& name=request.command;auto args=request.args;
    if(name=="pauseDevice") {
      foreground=false;call("pause");if((bool)call("status")["recording"]){call("recordStop");recording=juce::File();}
      call("suspendDevice");initialized=false;return {};
    }
    if(name=="resumeDevice") {foreground=true;return {};}
    if(name=="bundledPlugins")return bundled();
    if(name=="pluginCatalog"||name=="scan")return juce::Array<var>{};
    if(name=="init") {juce::MessageManagerLock lock(this);if(!lock.lockWasGained())return {};initialiseAudio();return call("status");}
    if(name=="configure"||name=="midi"){juce::MessageManagerLock lock(this);if(!lock.lockWasGained())return {};auto result=call(name,args);saveSettings();return result;}
    if(name=="devices"){juce::MessageManagerLock lock(this);if(!lock.lockWasGained())return {};return call(name,args);}
    if(name=="render") {
      auto file=juce::File::getSpecialLocation(juce::File::tempDirectory).getNonexistentChildFile("StudioWav-render",".wav");
      args.getDynamicObject()->setProperty("path",file.getFullPathName());
      try{auto result=call(name,args);result.getDynamicObject()->removeProperty("path");result.getDynamicObject()->setProperty("fileToken",registerFile(file));result.getDynamicObject()->setProperty("bytes",(double)file.getSize());return result;}catch(...){file.deleteFile();throw;}
    }
    if(name=="recordStart") {
      recording=dataDirectory().getChildFile("recordings").getNonexistentChildFile("Toma-"+juce::Time::getCurrentTime().formatted("%Y%m%d-%H%M%S"),".wav");
      args.getDynamicObject()->setProperty("path",recording.getFullPathName());return call(name,args);
    }
    if(name=="recordStop") {
      auto result=call(name,args);auto file=recording;recording=juce::File();result.getDynamicObject()->removeProperty("path");
      if(file.existsAsFile()&&file.getSize()<=40000000){juce::MemoryBlock bytes;if(!file.loadFileAsData(bytes))throw std::runtime_error("No se pudo leer la toma.");result.getDynamicObject()->setProperty("data","data:audio/wav;base64,"+juce::Base64::toBase64(bytes.getData(),bytes.getSize()));}
      else{result.getDynamicObject()->setProperty("data",var());result.getDynamicObject()->setProperty("warning","La toma se conserva en Abrir grabaciones; supera el limite movil de 40 MB para incorporarla al proyecto.");}return result;
    }
    if(name=="editor")throw std::runtime_error("En Android utiliza los parametros y presets de este panel.");
    if(name=="controlPanel")throw std::runtime_error("Selecciona el dispositivo y buffer en Dispositivos.");
#if STUDIOWAV_MOBILE_TESTS
    if(name=="mobileSelfTest"){
      call("stop");
      auto promise=std::make_shared<std::promise<var>>();auto result=promise->get_future();
      auto directory=dataDirectory().getChildFile("selftest");
      juce::MessageManager::callAsync([promise,directory]{try{promise->set_value(runMobileTests(directory));}catch(...){promise->set_exception(std::current_exception());}});
      while(result.wait_for(std::chrono::milliseconds(50))!=std::future_status::ready)if(threadShouldExit())return {};
      return result.get();
    }
#endif
    static const std::set<String> allowed{"status","devices","project","play","stop","pause","preview","focus","states","parameters","parameter","programs","program","resetStats","noteOn","noteOff"};
    if(!allowed.count(name))throw std::runtime_error("Operacion de audio no disponible.");
    return call(name,args);
  }
  void run() override {
    while(!threadShouldExit()) {
      std::optional<Request> request;
      {const juce::ScopedLock lock(queueLock);if(!queue.empty()){request=std::move(queue.front());queue.pop_front();}}
      if(request) {
        try {auto result=execute(*request);if(request->id.isNotEmpty())emit("studiowav:native-response",object({{"id",request->id},{"result",result}}));}
        catch(const std::exception& error) {if(request->id.isNotEmpty())emit("studiowav:native-response",object({{"id",request->id},{"error",String::fromUTF8(error.what())}}));}
      } else {
        if(foreground)try{emit("studiowav:native-status",call("status"));}catch(...){}
        wake.wait(foreground?50:1000);
      }
    }
    try{call("pause");if((bool)call("status")["recording"])call("recordStop");}catch(...){}
  }
};
std::unique_ptr<AudioHost> host;
class App final : public juce::JUCEApplication {
public:
  const String getApplicationName() override {return "StudioWav";}
  const String getApplicationVersion() override {return "0.10.0";}
  void initialise(const String&) override {host=std::make_unique<AudioHost>();}
  void shutdown() override {host.reset();const juce::ScopedLock lock(activityLock);if(vm&&activity){JNIEnv* env=nullptr;if(vm->GetEnv(reinterpret_cast<void**>(&env),JNI_VERSION_1_6)==JNI_OK)env->DeleteGlobalRef(activity);activity=nullptr;}}
  void suspended() override {if(host)host->lifecycle(false);}
  void resumed() override {if(host)host->lifecycle(true);}
};
} // namespace
} // namespace sw::mobile
extern "C" JNIEXPORT void JNICALL Java_dev_studiowav_android_MainActivity_nativeAttach(JNIEnv* env,jobject self) {
  const juce::ScopedLock lock(sw::mobile::activityLock);env->GetJavaVM(&sw::mobile::vm);
  if(sw::mobile::activity)env->DeleteGlobalRef(sw::mobile::activity);sw::mobile::activity=env->NewGlobalRef(self);
}
extern "C" JNIEXPORT void JNICALL Java_dev_studiowav_android_MainActivity_nativeRequest(JNIEnv* env,jclass,jstring id,jstring command,jstring args) {
  auto request=sw::mobile::Request{sw::mobile::fromJava(env,id),sw::mobile::fromJava(env,command),juce::JSON::parse(sw::mobile::fromJava(env,args))};
  if(!request.args.isObject()) {sw::mobile::emit("studiowav:native-response",sw::object({{"id",request.id},{"error","Solicitud de audio invalida."}}));return;}
  juce::MessageManager::callAsync([request=std::move(request)]() mutable {if(sw::mobile::host)sw::mobile::host->enqueue(std::move(request));else sw::mobile::emit("studiowav:native-response",sw::object({{"id",request.id},{"error","El motor esta iniciando. Vuelve a pulsar reproducir."}}));});
}
extern "C" JNIEXPORT void JNICALL Java_dev_studiowav_android_MainActivity_nativeLifecycle(JNIEnv*,jclass,jboolean active) {
  juce::MessageManager::callAsync([active]{if(sw::mobile::host)sw::mobile::host->lifecycle(active);});
}
extern "C" JNIEXPORT jstring JNICALL Java_dev_studiowav_android_MainActivity_nativeResolveFile(JNIEnv* env,jclass,jstring token) {
  const juce::ScopedLock lock(sw::mobile::filesLock);auto i=sw::mobile::exportedFiles.find(sw::mobile::fromJava(env,token));
  return sw::mobile::toJava(env,i==sw::mobile::exportedFiles.end()?sw::String():i->second.getFullPathName());
}
// JUCE locates the application factory using dlsym, including with hidden symbols.
extern "C" __attribute__((visibility("default"))) juce::JUCEApplicationBase* juce_CreateApplication();
START_JUCE_APPLICATION(sw::mobile::App)
