package server

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"testing"
	"time"
)

func TestForwardedLoginAddressTrust(t *testing.T) {
	a := &App{config: Config{TrustedProxyIPs: []string{"127.0.0.1", "::1", "10.0.0.1"}}}
	for _, tc := range []struct {
		peer, header, want string
		invalid            bool
	}{
		{"127.0.0.1:22", "198.51.100.1", "198.51.100.1", false},
		{"[::1]:22", "198.51.100.1, 10.0.0.1", "198.51.100.1", false},
		{"127.0.0.1:22", "192.0.2.99, 198.51.100.1", "198.51.100.1", false},
		{"198.51.100.2:22", "192.0.2.99", "198.51.100.2", false},
		{"198.51.100.2:22", "invalid", "198.51.100.2", false},
		{"127.0.0.1:22", "", "127.0.0.1", false},
		{"127.0.0.1:22", "::ffff:198.51.100.1", "198.51.100.1", false},
		{"127.0.0.1:22", "garbage", "", true},
	} {
		request := httptest.NewRequest("POST", "/", nil)
		request.RemoteAddr = tc.peer
		request.Header.Set("X-Forwarded-For", tc.header)
		got, err := a.loginClientIP(request)
		if (err != nil) != tc.invalid || got != tc.want {
			t.Fatalf("%+v: %q %v", tc, got, err)
		}
	}
	c := Config{TrustedProxyIPs: []string{"0.0.0.0/0"}}
	if c.Validate() == nil {
		t.Fatal("proxy CIDR accepted")
	}
}

func TestProxyLoginBucketsStayClientScoped(t *testing.T) {
	f := setup(t, func(c *Config) { c.TrustedProxyIPs = []string{"127.0.0.1", "::1"} })
	target, _ := url.Parse(f.http.URL)
	proxy := httputil.NewSingleHostReverseProxy(target)
	director := proxy.Director
	proxy.Director = func(r *http.Request) {
		client := r.URL.Query().Get("client")
		director(r)
		r.Header.Set("X-Forwarded-For", client)
	}
	server := httptest.NewServer(proxy)
	defer server.Close()
	login := func(client, password string, want int) {
		r, _ := http.NewRequest("POST", server.URL+"?client="+client, bytes.NewBufferString(`{"username":"operator","password":"`+password+`"}`))
		r.URL.Path = "/api/v1/auth/login"
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Forwarded-For", "203.0.113.99")
		response, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()
		if response.StatusCode != want {
			t.Fatalf("%s: got %d want %d", client, response.StatusCode, want)
		}
	}
	f.app.mu.Lock()
	f.app.attempts["ip:198.51.100.1"] = loginBucket{Failures: 14, Until: time.Now().Add(time.Minute)}
	f.app.mu.Unlock()
	login("198.51.100.1", "wrong", 401)
	login("198.51.100.1", testPassword, 429)
	login("198.51.100.2", testPassword, 200)
	f.app.mu.Lock()
	defer f.app.mu.Unlock()
	if f.app.attempts["ip:198.51.100.1"].Failures != 15 || f.app.attempts["ip:203.0.113.99"].Failures != 0 {
		t.Fatal("proxy buckets reset or spoofed", f.app.attempts)
	}
}

func TestLoginOperationalFailuresDoNotChargeAttempts(t *testing.T) {
	f := setup(t)
	call := func(want int) {
		request := httptest.NewRequest("POST", "/api/v1/auth/login", bytes.NewBufferString(`{"username":"operator","password":"`+testPassword+`"}`))
		request.RemoteAddr = "198.51.100.1:1000"
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		f.app.login(response, request)
		if response.Code != want {
			t.Fatalf("got %d want %d", response.Code, want)
		}
		f.app.mu.Lock()
		defer f.app.mu.Unlock()
		if len(f.app.attempts) != 0 {
			t.Fatal("operational error charged", f.app.attempts)
		}
	}
	f.app.hashing <- struct{}{}
	f.app.hashing <- struct{}{}
	call(429)
	<-f.app.hashing
	<-f.app.hashing
	f.failure.readFailures.Store(1)
	call(503)
	f.failure.fail.Store(true)
	call(503)
	f.failure.fail.Store(false)
}

func TestConcurrentLoginFailuresCannotExceedAllowance(t *testing.T) {
	f := setup(t)
	f.app.mu.Lock()
	f.app.attempts["user:operator"] = loginBucket{Failures: 14, Until: time.Now().Add(time.Minute)}
	f.app.mu.Unlock()
	results := make(chan int, 2)
	for i := 0; i < 2; i++ {
		go func() {
			response, err := http.Post(f.http.URL+"/api/v1/auth/login", "application/json", bytes.NewBufferString(`{"username":"operator","password":"wrong"}`))
			if err != nil {
				results <- 0
				return
			}
			defer response.Body.Close()
			results <- response.StatusCode
		}()
	}
	first, second := <-results, <-results
	if !((first == 401 && second == 429) || (first == 429 && second == 401)) {
		t.Fatal("concurrent limit bypassed", first, second)
	}
	f.app.mu.Lock()
	defer f.app.mu.Unlock()
	if f.app.attempts["user:operator"].Failures != 15 || f.app.attempts["user:operator"].Pending != 0 {
		t.Fatal("bad reservation accounting", f.app.attempts)
	}
}
