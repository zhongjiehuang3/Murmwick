using System.Text.Json;
using Murmwick.Core;
using Xunit;

namespace Murmwick.Tests;

public sealed class VoiceProtocolTests
{
    [Fact]
    public void LiveAndRealtimeUseSeparateSessionFormats()
    {
        Assert.Equal("gpt-live-1.2", ModelCatalog.RealtimeModels[0].Id);
        Assert.Equal("gpt-transcribe", ModelCatalog.TranscriptionModel);
        foreach (var model in ModelCatalog.RealtimeModels)
        {
            var config = JsonSerializer.SerializeToElement(RealtimeVoice.VoiceConfiguration(model.Id, true));
            var live = model.Id == ModelCatalog.Live;
            Assert.Equal(live ? "session.start" : "session.update", config.GetProperty("type").GetString());
            var session = config.GetProperty("session");
            var audio = session.GetProperty("audio");
            if (live)
                Assert.Equal(model.Id, session.GetProperty("model").GetString());
            else
                Assert.Equal("server_vad", audio.GetProperty("input")
                    .GetProperty("turn_detection")
                    .GetProperty("type")
                    .GetString());
            Assert.Equal(24000, (live ? audio : audio.GetProperty("input"))
                .GetProperty("format")
                .GetProperty("rate")
                .GetInt32());
        }
    }

    [Theory]
    [InlineData("session.started", VoiceEventKind.Ready)]
    [InlineData("session.input_transcript.delta", VoiceEventKind.UserText)]
    [InlineData("session.output_transcript.delta", VoiceEventKind.AssistantText)]
    [InlineData("session.output_audio.delta", VoiceEventKind.Audio)]
    public void LiveEventsReachThePlayer(string type, VoiceEventKind expected)
    {
        var parsed = RealtimeVoice.Parse(JsonSerializer.SerializeToElement(new { type, delta = "AQI=" }));
        Assert.Equal(expected, parsed?.Kind);
        if (expected == VoiceEventKind.Audio)
        {
            Assert.Equal("live", parsed!.Item);
            Assert.Equal(new byte[] { 1, 2 }, parsed.Pcm);
        }
    }

    [Fact]
    public async Task LessonsProduceCompleteMonoWaveOrFail()
    {
        static async IAsyncEnumerable<VoiceEvent> Events(string status)
        {
            await Task.Yield();
            yield return new(VoiceEventKind.Audio, Pcm: [1, 2]);
            yield return new(VoiceEventKind.Audio, Pcm: [3, 4]);
            yield return new(VoiceEventKind.ResponseDone, status);
        }
        var wav = await RealtimeVoice.LessonAudioAsync(Events("completed"));
        Assert.Equal("RIFF"u8.ToArray(), wav[..4]);
        Assert.Equal(24000, BitConverter.ToInt32(wav, 24));
        Assert.Equal(4, BitConverter.ToInt32(wav, 40));
        Assert.Equal(new byte[] { 1, 2, 3, 4 }, wav[44..]);
        await Assert.ThrowsAsync<MurmwickException>(() => RealtimeVoice.LessonAudioAsync(Events("incomplete")));
    }
}
