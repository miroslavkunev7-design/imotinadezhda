// Encode a linear Cycles radiance atlas. Driver in build-lightmap.sh.
// OIDN filters the illumination before multiplying by paint, tile, fabric, etc.
// RGB has a reversible shoulder for highlights. RGB = sqrt(L / (1 + max(L))).
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <fstream>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

// Minimal ABI declarations for OIDN 2.x and libwebp available with Blender/Linux.
extern "C" {
void* oidnNewDevice(int);
void oidnSetDeviceInt(void*,const char*,int);
void oidnCommitDevice(void*);
void* oidnNewFilter(void*,const char*);
void oidnSetSharedFilterImage(void*,const char*,void*,int,size_t,size_t,size_t,size_t,size_t);
void oidnSetFilterBool(void*,const char*,bool);
void oidnSetFilterInt(void*,const char*,int);
void oidnCommitFilter(void*);
void oidnExecuteFilter(void*);
int oidnGetDeviceError(void*,const char**);
void oidnReleaseFilter(void*);
void oidnReleaseDevice(void*);
size_t WebPEncodeRGB(const uint8_t*,int,int,int,float,uint8_t**);
void WebPFree(void*);
}
using namespace std;
void check(void* device) {
    const char* message;
    if (oidnGetDeviceError(device, &message)) throw runtime_error(message);
}
vector<float> readPass(const string& filename, int side) {
    ifstream input(filename,ios::binary);
    vector<float> data(size_t(side)*side*4);
    if (!input.read(reinterpret_cast<char*>(data.data()), data.size()*4))
        throw runtime_error("Missing or short Cycles bake " + filename);
    return data;
}
int main(int argc,char** argv) {
    if (argc<4) {
        cerr << "lightmap <bake folder> <side> <destination.webp> [quality] [refined.f32]\n";
        return 2;
    }
    const string path = string(argv[1]) + "/";
    const int side = stoi(argv[2]);
    const size_t count = size_t(side)*side;
    const string input=path+"light.f32", cache=path+"denoised.f32";
    const bool reuse=filesystem::exists(cache) && filesystem::file_size(cache)==count*16 &&
        filesystem::last_write_time(cache)>filesystem::last_write_time(input);
    vector<float> light = readPass(reuse?cache:input,side);
    if(!reuse) {
        void* device = oidnNewDevice(1); // CPU
        oidnSetDeviceInt(device,"numThreads",2);
        oidnCommitDevice(device);
        check(device);
        void* filter = oidnNewFilter(device,"RT");
        check(device);
        for (auto channel : {"color","output"})
            oidnSetSharedFilterImage(filter,channel,light.data(),3,side,side,0,16,16*side);
        oidnSetFilterBool(filter,"hdr",true);
        oidnSetFilterInt(filter,"maxMemoryMB",1152);
        oidnCommitFilter(filter);
        check(device);
        oidnExecuteFilter(filter);
        check(device);
        oidnReleaseFilter(filter);
        oidnReleaseDevice(device);
        ofstream denoised(cache,ios::binary);
        denoised.write(reinterpret_cast<const char*>(light.data()),light.size()*sizeof(float));
    }
    if (argc>5) light=readPass(argv[5],side);
    const char* weight=getenv("CONTACT_STRENGTH");
    const float strength=weight?stof(weight):1.24f;
    vector<uint8_t> contact(count,0);
    ifstream shadows(path+"contact.u8",ios::binary);
    if(shadows && !shadows.read(reinterpret_cast<char*>(contact.data()),count))
        throw runtime_error("Incomplete contact map");
    vector<float> pigment = readPass(path+"pigment.f32",side);
    vector<uint8_t> rgb(count*3);
    for (size_t i=0;i<count;i++) {
        float c[3], maximum=0;
        const float visibility=expf(-strength*float(contact[i])/255.f);
        for (size_t j=0;j<3;j++) {
            size_t k = i*4+j;
            c[j] = max(.0f,light[k]*pigment[k])*visibility;
            maximum = max(maximum,c[j]);
        }
        // Texture coordinates use the unflipped Blender UV origin. Three.js flips
        // the WebP for upload, including when native ImageBitmap is available.
        size_t y = side-1-i/side, x = i%side;
        for (int j=0;j<3;j++)
            rgb[(y*side+x)*3+j]=uint8_t(roundf(255*sqrtf(c[j]/(1.f+maximum))));
    }
    uint8_t* result = nullptr;
    auto bytes=WebPEncodeRGB(rgb.data(),side,side,3*side,argc<5?92.f:stof(argv[4]),&result);
    if (bytes==0) throw runtime_error("WebP encoding failed");
    ofstream output(argv[3],ios::binary);
    output.write(reinterpret_cast<char*>(result), bytes);
    WebPFree(result);
    cout<<bytes<<" bytes "<<argv[3]<<endl;
}
