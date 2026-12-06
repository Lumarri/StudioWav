#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
juce::AudioProcessor *createPianoProcessor();
juce::AudioProcessor *createKickProcessor();
juce::AudioProcessor *createTripleProcessor();
juce::AudioProcessor *createFmProcessor();
juce::AudioProcessor *createPluckProcessor();
namespace sw::mobile {
inline std::unique_ptr<juce::AudioProcessor>
createProcessor(const juce::String &id) {
  if (id == "studiowav-bundled:piano")
    return std::unique_ptr<juce::AudioProcessor>(createPianoProcessor());
  if (id == "studiowav-bundled:kick")
    return std::unique_ptr<juce::AudioProcessor>(createKickProcessor());
  if (id == "studiowav-bundled:triple")
    return std::unique_ptr<juce::AudioProcessor>(createTripleProcessor());
  if (id == "studiowav-bundled:fm")
    return std::unique_ptr<juce::AudioProcessor>(createFmProcessor());
  if (id == "studiowav-bundled:pluck")
    return std::unique_ptr<juce::AudioProcessor>(createPluckProcessor());
  return {};
}
inline juce::MemoryBlock unwrapState(const juce::MemoryBlock &state) {
  if (auto xml = juce::AudioProcessor::getXmlFromBinary(state.getData(),
                                                        (int)state.getSize()))
    if (auto *component = xml->getChildByName("IComponent")) {
      juce::MemoryBlock inner;
      if (inner.fromBase64Encoding(component->getAllSubText()))
        return inner;
    }
  return state;
}
inline juce::MemoryBlock wrapState(const juce::MemoryBlock &inner) {
  juce::XmlElement xml("VST3PluginState");
  xml.createNewChildElement("IComponent")
      ->addTextElement(inner.toBase64Encoding());
  juce::MemoryBlock result;
  juce::AudioProcessor::copyXmlToBinary(xml, result);
  return result;
}
} // namespace sw::mobile
