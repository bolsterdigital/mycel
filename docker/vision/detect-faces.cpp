// Finds faces in one prepared picture with YuNet on the distribution's OpenCV, and answers with
// rectangles. It is started once per picture inside the sandbox of
// packages/api/src/video/codec-sandbox.ts, so its memory, and whatever it saw, is gone when it answers.
//
//   mycel-detect-faces <model.onnx> <canvas>
//
// The canvas is 640 x 640 raw BGR pixels, scaled and padded by the worker (yunet.ts): this program
// decodes no image format. It prints one line of JSON: a row per candidate with x, y, width,
// height, the height of the eyes and the score, in canvas pixels. It exits with 5 when the memory
// the sandbox allows it runs out.
//
// Rejected: Python beside the worker (782 MB of packages against 25), and an ONNX runtime for Node
// (300 MB, decoding the network's answer ourselves, inside the process that holds the credentials).

#include <cstdio>
#include <exception>
#include <fstream>
#include <new>
#include <opencv2/core/ocl.hpp>
#include <opencv2/objdetect/face.hpp>

namespace {
constexpr int kSide = 640;
constexpr float kScore = 0.5F;
constexpr float kOverlap = 0.3F;
}  // namespace

int main(int argc, char** argv) try {
  if (argc != 3) return 2;
  cv::setNumThreads(1);
  cv::ocl::setUseOpenCL(false);

  cv::Mat canvas(kSide, kSide, CV_8UC3);
  const auto size = static_cast<std::streamsize>(canvas.total() * canvas.elemSize());
  std::ifstream file(argv[2], std::ios::binary);
  file.read(reinterpret_cast<char*>(canvas.data), size);
  if (file.gcount() != size || file.peek() != std::ifstream::traits_type::eof()) return 3;

  cv::Mat faces;
  cv::FaceDetectorYN::create(argv[1], "", cv::Size(kSide, kSide), kScore, kOverlap)
      ->detect(canvas, faces);

  std::printf("{\"faces\":[");
  for (int i = 0; i < faces.rows; i++) {
    const float* f = faces.ptr<float>(i);
    // Columns 5 and 7 are the heights of the two eyes, 14 is the score.
    std::printf("%s[%.9g,%.9g,%.9g,%.9g,%.9g,%.9g]", i ? "," : "", f[0], f[1], f[2], f[3],
                (f[5] + f[7]) * 0.5, f[14]);
  }
  std::printf("]}\n");
  return 0;
} catch (const std::bad_alloc&) {
  return 5;
} catch (const cv::Exception& error) {
  // OpenCV's messages can quote its input; the exit code is enough.
  return error.code == cv::Error::StsNoMem ? 5 : 4;
} catch (const std::exception&) {
  return 4;
}
