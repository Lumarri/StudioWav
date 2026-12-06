#include "MobileTests.h"
#include "BundledProcessors.h"
#if STUDIOWAV_MOBILE_TESTS
namespace sw::mobile {
var runMobileTests(const juce::File &directory) {
  auto check = [](bool ok, const char *message) {
    if (!ok)
      throw std::runtime_error(message);
  };
  Engine isolated;
  check(isolated.selfTest(directory) == 0, "Engine self-test failed");
  int presets = 0, states = 0;
  var results(juce::Array<var>{});
  for (auto id : {"piano", "kick", "triple", "fm", "pluck"}) {
    auto processor = createProcessor("studiowav-bundled:" + String(id));
    check(processor != nullptr && processor->getNumPrograms() == 8,
          "Missing instrument or preset bank");
    processor->setRateAndBufferSizeDetails(48000, 256);
    processor->prepareToPlay(48000, 256);
    for (int program = 0; program < 8; ++program) {
      processor->reset();
      processor->setCurrentProgram(program);
      juce::MemoryBlock state;
      processor->getStateInformation(state);
      auto copy = createProcessor("studiowav-bundled:" + String(id));
      auto inner = unwrapState(wrapState(state));
      copy->setStateInformation(inner.getData(), (int)inner.getSize());
      check(copy->getCurrentProgram() == program,
            "Preset state did not restore");
      auto &a = processor->getParameters();
      auto &b = copy->getParameters();
      check(a.size() == b.size(), "Parameter count mismatch");
      for (int i = 0; i < a.size(); ++i)
        check(std::abs(a[i]->getValue() - b[i]->getValue()) < .0001f,
              "Parameter state did not restore");
      ++states;
      juce::AudioBuffer<float> audio(2, 256);
      juce::MidiBuffer midi;
      midi.addEvent(juce::MidiMessage::allNotesOff(1), 0);
      midi.addEvent(juce::MidiMessage::noteOn(1, 60, .8f), 1);
      float peak = 0;
      for (int block = 0; block < 96; ++block) {
        audio.clear();
        processor->processBlock(audio, midi);
        midi.clear();
        float value = audio.getMagnitude(0, 256);
        check(std::isfinite(value) && value < 20,
              "Non-finite or runaway synth output");
        peak = juce::jmax(peak, value);
        if (block == 47)
          midi.addEvent(juce::MidiMessage::noteOff(1, 60), 0);
      }
      check(peak > .00001f, "Silent preset");
      ++presets;
      results.append(
          object({{"instrument", id}, {"program", program}, {"peak", peak}}));
    }
    processor->releaseResources();
  }
  auto report = object({{"passed", true},
                        {"presetsRendered", presets},
                        {"statesRestored", states},
                        {"midiEventObserved", true},
                        {"routingCycleRejected", true},
                        {"synths", results}});
  directory.getChildFile("mobile-self-test.json").replaceWithText(juce::JSON::toString(report));
  return report;
}
} // namespace sw::mobile
#endif
