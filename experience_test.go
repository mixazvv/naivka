package main

import (
	"reflect"
	"testing"
)

func TestExperienceDoesNotRestartCore(t *testing.T) {
	s := DefaultSettings()
	original := s.fingerprint()
	s.Experience = ExperienceSettings{Landscape: "lake", Weather: "snow", Economy: true, Home: "compact", Activity: "services", Expanded: true, Diagram: "tree", Effects: "off", Sound: "retro", Volume: 87, Atmosphere: "night", Density: "compact", PinnedPrograms: []string{"firefox.exe"}, Labels: "full"}
	if s.fingerprint() != original {
		t.Fatal("presentation settings restart core")
	}
	dir := t.TempDir()
	if err := SaveSettings(dir, s); err != nil {
		t.Fatal(err)
	}
	got, err := LoadSettings(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got.Experience, s.Experience) {
		t.Fatal("experience settings not preserved", got.Experience)
	}
}
func TestExperienceNormalization(t *testing.T) {
	s := DefaultSettings()
	s.Experience = ExperienceSettings{Effects: "bad", Sound: "bad", Atmosphere: "bad", Volume: 200, Labels: "bad"}
	s.normalize()
	if s.Experience.Effects != "balanced" || s.Experience.Sound != "off" || s.Experience.Atmosphere != "off" || s.Experience.Volume != 100 || s.Experience.Labels != "minimal" {
		t.Fatal(s.Experience)
	}
	if DefaultSettings().Experience.Sound != "off" {
		t.Fatal("sound enabled by default")
	}
}

func TestScenePreferences(t *testing.T) {
	s := DefaultSettings()
	s.normalize()
	original := s.fingerprint()
	s.Experience.Landscape, s.Experience.Weather, s.Experience.Economy = "lake", "rain", true
	s.normalize()
	if s.Experience.Landscape != "lake" || s.Experience.Weather != "rain" || !s.Experience.Economy || s.fingerprint() != original {
		t.Fatal("presentation must persist independently of connection settings")
	}
	s.Experience.Landscape, s.Experience.Weather = "unknown", "unknown"
	s.normalize()
	if s.Experience.Landscape != "" || s.Experience.Weather != "" {
		t.Fatal("unknown scenes must use local defaults")
	}
}
