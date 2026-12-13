// Optional Linux/glibc diagnostic; use on a short run, outside performance
// samples. GStreamer resolves CUDA with dlsym, so LD_AUDIT is needed instead of
// LD_PRELOAD.
#define _GNU_SOURCE
#include <cuda.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static int trace_fd = -1;
static pthread_once_t trace_once = PTHREAD_ONCE_INIT;

static void open_trace(void) {
    const char *prefix = getenv("KUMORI_CUDA_TRACE");
    if (!prefix || !*prefix)
        return;
    char path[4096];
    int size =
        snprintf(path, sizeof(path), "%s.%ld.csv", prefix, (long)getpid());
    if (size < 0 || (size_t)size >= sizeof(path))
        return;
    trace_fd = open(path, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0600);
    if (trace_fd >= 0) {
        const char header[] = "monotonic_ns,function,source_type,destination_"
                              "type,width_bytes,height,result\n";
        ssize_t written = write(trace_fd, header, sizeof(header) - 1);
        if (written != sizeof(header) - 1) {
            close(trace_fd);
            trace_fd = -1;
        }
    }
}

static void trace_copy(const char *function, int source, int destination,
                       size_t width, size_t height, CUresult result) {
    pthread_once(&trace_once, open_trace);
    if (trace_fd < 0)
        return;
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    char line[256];
    int size =
        snprintf(line, sizeof(line), "%llu,%s,%d,%d,%zu,%zu,%d\n",
                 (unsigned long long)now.tv_sec * 1000000000ULL +
                     (unsigned long long)now.tv_nsec,
                 function, source, destination, width, height, (int)result);
    if (size > 0 && (size_t)size < sizeof(line)) {
        ssize_t written = write(trace_fd, line, (size_t)size);
        (void)written;
    }
}

static CUresult (*copy_2d_async)(const CUDA_MEMCPY2D *, CUstream);
static CUresult (*copy_2d)(const CUDA_MEMCPY2D *);
static CUresult (*copy_htod_async)(CUdeviceptr, const void *, size_t, CUstream);
static CUresult (*copy_dtoh_async)(void *, CUdeviceptr, size_t, CUstream);
static CUresult (*copy_htod)(CUdeviceptr, const void *, size_t);
static CUresult (*copy_dtoh)(void *, CUdeviceptr, size_t);

static CUresult trace_2d_async(const CUDA_MEMCPY2D *copy, CUstream stream) {
    CUresult result = copy_2d_async(copy, stream);
    trace_copy("cuMemcpy2DAsync_v2", copy->srcMemoryType, copy->dstMemoryType,
               copy->WidthInBytes, copy->Height, result);
    return result;
}

static CUresult trace_2d(const CUDA_MEMCPY2D *copy) {
    CUresult result = copy_2d(copy);
    trace_copy("cuMemcpy2D_v2", copy->srcMemoryType, copy->dstMemoryType,
               copy->WidthInBytes, copy->Height, result);
    return result;
}

static CUresult trace_htod_async(CUdeviceptr destination, const void *source,
                                 size_t size, CUstream stream) {
    CUresult result = copy_htod_async(destination, source, size, stream);
    trace_copy("cuMemcpyHtoDAsync_v2", CU_MEMORYTYPE_HOST, CU_MEMORYTYPE_DEVICE,
               size, 1, result);
    return result;
}

static CUresult trace_dtoh_async(void *destination, CUdeviceptr source,
                                 size_t size, CUstream stream) {
    CUresult result = copy_dtoh_async(destination, source, size, stream);
    trace_copy("cuMemcpyDtoHAsync_v2", CU_MEMORYTYPE_DEVICE, CU_MEMORYTYPE_HOST,
               size, 1, result);
    return result;
}

static CUresult trace_htod(CUdeviceptr destination, const void *source,
                           size_t size) {
    CUresult result = copy_htod(destination, source, size);
    trace_copy("cuMemcpyHtoD_v2", CU_MEMORYTYPE_HOST, CU_MEMORYTYPE_DEVICE,
               size, 1, result);
    return result;
}

static CUresult trace_dtoh(void *destination, CUdeviceptr source, size_t size) {
    CUresult result = copy_dtoh(destination, source, size);
    trace_copy("cuMemcpyDtoH_v2", CU_MEMORYTYPE_DEVICE, CU_MEMORYTYPE_HOST,
               size, 1, result);
    return result;
}

unsigned int la_version(unsigned int version) {
    return version < LAV_CURRENT ? version : LAV_CURRENT;
}

unsigned int la_objopen(struct link_map *map, Lmid_t namespace_id,
                        uintptr_t *cookie) {
    (void)map;
    (void)namespace_id;
    (void)cookie;
    return LA_FLG_BINDTO | LA_FLG_BINDFROM;
}

uintptr_t la_symbind64(Elf64_Sym *symbol, unsigned int index,
                       uintptr_t *reference, uintptr_t *definition,
                       unsigned int *flags, const char *name) {
    (void)index;
    (void)reference;
    (void)definition;
    (void)flags;
#define INTERCEPT(symbol_name, original, wrapper)                              \
    if (strcmp(name, symbol_name) == 0) {                                      \
        original = (__typeof__(original))symbol->st_value;                     \
        return (uintptr_t)wrapper;                                             \
    }
    INTERCEPT("cuMemcpy2DAsync_v2", copy_2d_async, trace_2d_async)
    INTERCEPT("cuMemcpy2D_v2", copy_2d, trace_2d)
    INTERCEPT("cuMemcpyHtoDAsync_v2", copy_htod_async, trace_htod_async)
    INTERCEPT("cuMemcpyDtoHAsync_v2", copy_dtoh_async, trace_dtoh_async)
    INTERCEPT("cuMemcpyHtoD_v2", copy_htod, trace_htod)
    INTERCEPT("cuMemcpyDtoH_v2", copy_dtoh, trace_dtoh)
#undef INTERCEPT
    return symbol->st_value;
}
