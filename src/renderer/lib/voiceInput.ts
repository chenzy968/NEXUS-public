export async function openVoiceInput(deviceId?: string): Promise<MediaStream> {
  await window.nexus?.voice.authorize();
  return navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId && { deviceId: { exact: deviceId } }),
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
    video: false,
  });
}

export function voiceInputError(cause: unknown): string {
  if (cause instanceof DOMException) {
    if (cause.name === "NotAllowedError") return "请在系统设置中允许 NEXUS 使用麦克风。";
    if (cause.name === "NotFoundError" || cause.name === "OverconstrainedError") return "找不到这个麦克风，请换一个设备。";
    if (cause.name === "NotReadableError") return "暂时无法读取麦克风，请检查设备是否被占用。";
  }
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "")
    : "暂时无法使用麦克风。";
}
