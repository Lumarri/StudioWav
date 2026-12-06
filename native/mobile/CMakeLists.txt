cmake_minimum_required(VERSION 3.22)
project(StudioWavMobile VERSION 0.10.0 LANGUAGES C CXX ASM)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)
set(CMAKE_VISIBILITY_INLINES_HIDDEN YES)
set_property(GLOBAL PROPERTY JOB_POOLS native_compile=2)
set(CMAKE_JOB_POOL_COMPILE native_compile)
get_filename_component(ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
set(JUCE "${ROOT}/native/vendor/JUCE-8.0.12/modules")
if(NOT EXISTS "${JUCE}/juce_core/juce_core.cpp")
  message(FATAL_ERROR "Run python scripts/setup-juce.py first")
endif()
add_compile_definitions(JUCE_ANDROID=1 JUCE_ANDROID_API_VERSION=26 JUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1
  JUCE_STANDALONE_APPLICATION=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_PLUGINHOST_VST3=0
  JUCE_USE_CDREADER=0 JUCE_USE_CDBURNER=0
  JUCE_APPLICATION_NAME_STRING="StudioWav" JUCE_APPLICATION_VERSION_STRING="0.10.0")
set(MODULES juce_core juce_events juce_data_structures juce_graphics juce_gui_basics juce_gui_extra
  juce_audio_basics juce_audio_formats juce_audio_devices juce_audio_processors_headless
  juce_audio_processors juce_audio_utils juce_cryptography)
foreach(module IN LISTS MODULES)
  add_compile_definitions(JUCE_MODULE_AVAILABLE_${module}=1)
  list(APPEND MODULE_SOURCES "${JUCE}/${module}/${module}.cpp")
endforeach()
include_directories("${JUCE}" "${ROOT}/native" "${CMAKE_CURRENT_BINARY_DIR}" "${ANDROID_NDK}/sources/android/cpufeatures")
file(READ "${ROOT}/electron/instruments.json" BANK)
file(READ "${ROOT}/electron/instrument-descriptors.json" DESCRIPTORS)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${ROOT}/electron/instruments.json" "${ROOT}/electron/instrument-descriptors.json")
configure_file(StudioWavPresetData.h.in StudioWavPresetData.h @ONLY)
set(IDS piano kick triple fm pluck)
set(FACTORIES Piano Kick Triple Fm Pluck)
foreach(kind RANGE 0 4)
  list(GET IDS ${kind} id)
  list(GET FACTORIES ${kind} factory)
  if(kind LESS 2)
    set(source Instruments.cpp)
  else()
    set(source Synths.cpp)
  endif()
  add_library(synth_${id} OBJECT "${ROOT}/native/${source}")
  target_compile_definitions(synth_${id} PRIVATE STUDIOWAV_KIND=${kind} STUDIOWAV_KICK=${kind}
    STUDIOWAV_INSTRUMENT_ID="${id}" swbank=swbank_${id} createPluginFilter=create${factory}Processor)
  list(APPEND SYNTH_OBJECTS $<TARGET_OBJECTS:synth_${id}>)
endforeach()
add_subdirectory("${JUCE}/juce_audio_devices/native/oboe" "oboe")
add_library(cpufeatures STATIC "${ANDROID_NDK}/sources/android/cpufeatures/cpu-features.c")
add_library(juce_jni SHARED ${MODULE_SOURCES} ${SYNTH_OBJECTS}
  "${JUCE}/juce_core/juce_core_CompilationTime.cpp"
  "${JUCE}/juce_graphics/juce_graphics_Harfbuzz.cpp"
  "${JUCE}/juce_graphics/juce_graphics_Sheenbidi.c"
  "${ROOT}/native/Engine.cpp" "${ROOT}/native/ChannelEffects.cpp"
  MobileApp.cpp MobileTests.cpp)
set_source_files_properties(MobileApp.cpp MobileTests.cpp PROPERTIES
  COMPILE_DEFINITIONS "$<$<CONFIG:Debug>:STUDIOWAV_MOBILE_TESTS=1>")
target_link_libraries(juce_jni PRIVATE oboe cpufeatures android log EGL GLESv2)
target_compile_options(juce_jni PRIVATE -ffunction-sections -fdata-sections)
target_link_options(juce_jni PRIVATE -Wl,--gc-sections -Wl,-z,max-page-size=16384)
